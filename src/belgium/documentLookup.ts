import { z } from 'zod'
import type { ToolFn } from '../../types'
import { Collection } from 'mongodb'
import { getMongoDb } from '../../index' // Adjust path based on your project structure

// Define valid options as constants for document fields
const VALID_DOCUMENT_TYPES = [
    "Loi", 
    "Arrêté royal", 
    "Arrêté ministériel", 
    "Décret", 
    "Ordonnance",
    "Règlement",
    "Constitution",
    "DECRET"
];

const VALID_LANGUAGES = [
    "FR",
    "NL",
    "DE"
];

const VALID_STATUS = [
    "En vigueur",
    "Abrogé",
    "Modifié",
    "Suspendu"
];

// Mapping for English to French status terms
const STATUS_MAPPING: Record<string, string> = {
    "in force": "En vigueur",
    "active": "En vigueur",
    "abrogated": "Abrogé",
    "repealed": "Abrogé",
    "cancelled": "Abrogé",
    "modified": "Modifié",
    "amended": "Modifié",
    "suspended": "Suspendu"
};

// Generic validator for enum fields
function validateEnum(
    value: string, 
    validOptions: string[], 
    fieldName: string,
    caseInsensitive: boolean = false
): { 
    isValid: boolean;
    correctedValue?: string;
    errorMessage?: string 
} {
    // Check exact match
    if (validOptions.includes(value)) {
        return { isValid: true, correctedValue: value };
    }
    
    // Check case-insensitive match if enabled
    if (caseInsensitive) {
        const matchedOption = validOptions.find(
            option => option.toLowerCase() === value.toLowerCase()
        );
        if (matchedOption) {
            return { isValid: true, correctedValue: matchedOption };
        }
    }
    
    return {
        isValid: false,
        errorMessage: `Invalid ${fieldName} "${value}". Valid options are: ${validOptions.join(', ')}`
    };
}

// Date validator
function validateDate(dateString: string): boolean {
    // Basic date format validation (YYYY-MM-DD)
    const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
    if (!dateRegex.test(dateString)) {
        return false;
    }
    
    const date = new Date(dateString);
    return date instanceof Date && !isNaN(date.getTime());
}

// Preprocess filters to remove empty/invalid values
function preprocessFilters(filters: any): any {
    const cleaned: any = {};
    
    for (const [key, value] of Object.entries(filters)) {
        // Skip undefined and null values
        if (value === undefined || value === null) {
            continue;
        }
        
        // Handle strings
        if (typeof value === 'string') {
            const trimmed = value.trim();
            if (trimmed !== '') {
                cleaned[key] = trimmed;
            }
        }
        // Handle numbers
        else if (typeof value === 'number') {
            // For page_number, only include positive numbers
            if (key === 'page_number' && value > 0) {
                cleaned[key] = value;
            } else if (key !== 'page_number') {
                // Include other numeric fields even if 0
                cleaned[key] = value;
            }
        }
        // Handle other types (booleans, objects, etc.)
        else {
            cleaned[key] = value;
        }
    }
    
    return cleaned;
}

export const documentSearchToolDefinition = {
    name: "document_lookup",
    description: "Perform a MongoDB lookup in the law document collection based on the provided arguments.",
    parameters: z.object({
        query: z.string().describe("the original user query"),
        filters: z.object({
            // Text search fields
            title: z.string().optional().describe("Title of the document (partial match)"),
            source: z.string().optional().describe("Source of the document"),
            
            // Enum fields with validation
            status: z.string().optional().describe("Document status"),
            document_type: z.string().optional().describe("Type of legal document"),
            language: z.string().optional().describe("Language code (FR, NL, DE)"),
            
            // Exact match fields
            document_number: z.string().optional().describe("Exact document number"),
            dossier_number: z.string().optional().describe("Exact dossier number"),
            page_number: z.number().optional().describe("Page number"),
            
            // Date fields
            effective_date: z.string().optional().describe("Effective date (YYYY-MM-DD format)"),
            publication_date: z.string().optional().describe("Publication date (YYYY-MM-DD format)"),
            
            // Date range queries
            effective_date_from: z.string().optional().describe("Effective date from (YYYY-MM-DD)"),
            effective_date_to: z.string().optional().describe("Effective date to (YYYY-MM-DD)"),
            publication_date_from: z.string().optional().describe("Publication date from (YYYY-MM-DD)"),
            publication_date_to: z.string().optional().describe("Publication date to (YYYY-MM-DD)"),
        }).describe("Structured parameters for the MongoDB search for a law document")
    })
}

type Args = z.infer<typeof documentSearchToolDefinition.parameters>

export const documentSearchTool: ToolFn<Args, string> = async ({ toolArgs }) => {
    // Preprocess filters to remove empty values
    const cleanedFilters = preprocessFilters(toolArgs.filters);
    
    // Update toolArgs with cleaned filters for validation
    toolArgs.filters = cleanedFilters;
    
    // Collect all validation errors
    const errors: string[] = [];
    
    // Validate document_type if present
    if (toolArgs.filters.document_type) {
        const validation = validateEnum(
            toolArgs.filters.document_type,
            VALID_DOCUMENT_TYPES,
            "document_type",
            true  // case-insensitive for French terms
        );
        
        if (!validation.isValid) {
            errors.push(validation.errorMessage || 'Invalid document_type');
        } else if (validation.correctedValue) {
            toolArgs.filters.document_type = validation.correctedValue;
        }
    }
    
    // Validate language if present
    if (toolArgs.filters.language) {
        const validation = validateEnum(
            toolArgs.filters.language,
            VALID_LANGUAGES,
            "language",
            true  // case-insensitive
        );
        
        if (!validation.isValid) {
            errors.push(validation.errorMessage || 'Invalid language');
        } else if (validation.correctedValue) {
            toolArgs.filters.language = validation.correctedValue;
        }
    }
    
    // Validate status if present
    if (toolArgs.filters.status) {
        // First try to map English terms to French
        const englishStatus = toolArgs.filters.status.toLowerCase();
        if (STATUS_MAPPING[englishStatus]) {
            toolArgs.filters.status = STATUS_MAPPING[englishStatus];
        }
        
        const validation = validateEnum(
            toolArgs.filters.status,
            VALID_STATUS,
            "status",
            true  // case-insensitive
        );
        
        if (!validation.isValid) {
            errors.push(validation.errorMessage || 'Invalid status');
        } else if (validation.correctedValue) {
            toolArgs.filters.status = validation.correctedValue;
        }
    }
    
    // Validate dates if present
    const dateFields = [
        'effective_date', 
        'publication_date', 
        'effective_date_from', 
        'effective_date_to',
        'publication_date_from',
        'publication_date_to'
    ];
    
    for (const field of dateFields) {
        const value = (toolArgs.filters as any)[field];
        if (value && !validateDate(value)) {
            errors.push(`Invalid date format for ${field}: "${value}". Use YYYY-MM-DD format.`);
        }
    }
    
    // If there are validation errors, return them all
    if (errors.length > 0) {
        return JSON.stringify({
            success: false,
            errors: errors,
            message: 'Validation failed',
            cleanedFilters: cleanedFilters
        }, null, 2);
    }
    
    // Build the MongoDB search object - only with cleaned values
    const searchObject: Record<string, any> = {};
    
    Object.entries(toolArgs.filters).forEach(([key, value]) => {
        // No need to check for empty values here as they've been preprocessed
        switch (key) {
            case "title":
            case "source":
                // Case-insensitive regex search for text fields
                searchObject[key] = { $regex: value, $options: 'i' };
                break;
                
            case "document_number":
            case "dossier_number":
                // Exact match for document identifiers
                searchObject[key] = value;
                break;
                
            case "page_number":
                // Direct numeric match
                searchObject[key] = value;
                break;
                
            case "effective_date":
            case "publication_date":
                // Direct match for specific dates
                searchObject[key] = value;
                break;
                
            case "effective_date_from":
                // Range query for effective_date
                if (!searchObject.effective_date) searchObject.effective_date = {};
                searchObject.effective_date.$gt = value;
                break;
                
            case "effective_date_to":
                // Range query for effective_date
                if (!searchObject.effective_date) searchObject.effective_date = {};
                searchObject.effective_date.$lt = value;
                break;
                
            case "publication_date_from":
                // Range query for publication_date
                if (!searchObject.publication_date) searchObject.publication_date = {};
                searchObject.publication_date.$gte = value;
                break;
            case "publication_date_to":
                // Range query for publication_date
                if (!searchObject.publication_date) searchObject.effective_date = {};
                searchObject.publication_date.$lt = value;
                break;
                
            case "document_type":
            case "language":
            case "status":
                // Direct match for validated enum fields
                searchObject[key] = value;
                break;
                
            default:
                // Default to exact match for any other fields
                searchObject[key] = value;
        }
    });
            console.log('searchObject', searchObject)
    try {
        // Get the shared MongoDB connection
        const db = await getMongoDb();
        const collection: Collection = db.collection('lawroots');
        
        // Execute the query with projection - only return document_number
        const results = await collection
            .find(searchObject)
            .project({ 
                document_number: 1, 
                _id: 0 
            })
            .limit(100)  // Set a reasonable limit to prevent overwhelming results
            .toArray();
        
        // Format the response
        if (results.length === 0) {
            return JSON.stringify({
                success: true,
                query: toolArgs.query,
                filters: searchObject,
                count: 0,
                document_numbers: [],
                message: 'No documents found matching the criteria'
            }, null, 2);
        }
        
        // Extract only document numbers
        const document_numbers = results
            .filter(doc => doc.document_number != null)
            .map(doc => doc.document_number);
        
        return JSON.stringify({
            success: true,
            query: toolArgs.query,
            filters: searchObject,
            count: document_numbers.length,
            document_numbers: document_numbers,
            message: `Found ${document_numbers.length} document(s) matching your criteria`
        }, null, 2);
        
    } catch (error) {
        console.error('Database query error:', error);
        return JSON.stringify({
            success: false,
            error: `Database query failed: ${error}`,
            query: toolArgs.query,
            filters: searchObject
        }, null, 2);
    }
}