import { z } from 'zod'
import type { ToolFn } from '../../types'
import { Collection } from 'mongodb'
import { getMongoDb } from '../../index' // Adjust path based on your project structure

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

// Define valid options as constants
const VALID_DECISION_TYPES = [
    "Arrêt", 
    "Avis", 
    "Décision", 
    "Jugement", 
    "Ordonnance", 
    "Recommandation"
];

const VALID_COURT_CATEGORIES = [
    "APPEAL",
    "BASE", 
    "SUPREME",
    "NON-JUD"
];

const VALID_LANGUAGES = [
    "FR",
    "NL"
];

const VALID_DECISION_OUTCOMES = [
    "REFERRAL",
    "ANNULATION",
    "CONFIRMATION",
    "CASSATION",
    "REVOCATION",
    "PARTIAL_ANNULATION",
    "PARTIAL_CASSATION",
    "REJECTION",
    "DESISTEMENT",
    "SUSPENSION"
];

export const decisionSearchToolDefinition = {
    name: "decision_lookup",
    description: "Implement the logic to perform a MongoDB lookup in the decision collection based on the provided arguments.",
    parameters: z.object({
        query: z.string().describe("the original user query"),
        filters: z.object({
            type_accuracy: z.number().min(0).max(100).optional(),
            decision_id: z.string().optional(),
            judge: z.string().optional(),
            case: z.string().optional(),
            jurisdiction: z.string().optional(),
            chamber: z.string().optional(),
            decision_outcome: z.string().optional(),
            decision_recap: z.string().optional(),
            court_category: z.string().optional(),
            court: z.string().optional(),
            case_number: z.string().optional(),
            object_type: z.string().optional(),
            judge_name: z.string().optional(),
            decision_type: z.string().optional(),
            decision_date: z.string().optional(),
            category: z.string().optional(),
            court_order: z.string().optional(),
            language: z.string().optional(),
        }).describe("Structured parameters for the MongoDB query")
    })
}

type Args = z.infer<typeof decisionSearchToolDefinition.parameters>

export const decisionSearchTool: ToolFn<Args, string> = async ({ toolArgs }) => {
    
    // Collect all validation errors
    const errors: string[] = [];
    
    // Validate decision_type
    if (toolArgs.filters.decision_type) {
        const validation = validateEnum(
            toolArgs.filters.decision_type,
            VALID_DECISION_TYPES,
            "decision_type",
            true  // case-insensitive for French terms
        );
        
        if (!validation.isValid) {
            errors.push(validation.errorMessage || 'Invalid decision_type');
        } else if (validation.correctedValue) {
            toolArgs.filters.decision_type = validation.correctedValue;
        }
    }
    
    // Validate court_category
    if (toolArgs.filters.court_category) {
        const validation = validateEnum(
            toolArgs.filters.court_category,
            VALID_COURT_CATEGORIES,
            "court_category",
            true  // case-insensitive
        );
        
        if (!validation.isValid) {
            errors.push(validation.errorMessage || 'Invalid court_category');
        } else if (validation.correctedValue) {
            toolArgs.filters.court_category = validation.correctedValue;
        }
    }
    
    // Validate language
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
    
    // Validate decision_outcome
    if (toolArgs.filters.decision_outcome) {
        const validation = validateEnum(
            toolArgs.filters.decision_outcome,
            VALID_DECISION_OUTCOMES,
            "decision_outcome",
            true  // case-insensitive
        );
        
        if (!validation.isValid) {
            errors.push(validation.errorMessage || 'Invalid decision_outcome');
        } else if (validation.correctedValue) {
            toolArgs.filters.decision_outcome = validation.correctedValue;
        }
    }
    
    // If there are validation errors, return them all
    if (errors.length > 0) {
        return JSON.stringify({
            success: false,
            errors: errors,
            message: 'Validation failed'
        }, null, 2);
    }
    
    // Build the MongoDB search object
    const searchObject: Record<string, any> = {};
    
    Object.entries(toolArgs.filters).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== '' && key !== "type_accuracy" && key !== "object_type") {
            switch (key) {
                case "case_number":
                    searchObject["rol_number"] = value;
                    break;
                case 'judge_name':    
                case 'judge':
                    searchObject["judges.judge_name"] = { $regex: value, $options: 'i' };
                    break;
                    
                case 'language':
                    searchObject["language_metadata"] = value;
                    break;
                    
                case 'court_order':
                    // Case-insensitive regex for text fields
                    searchObject[key] = { $regex: value, $options: 'i' };
                    break;
                
                case 'year':
                    // Direct match for numeric fields
                    if(typeof value === 'number' && value > 0) {
                        searchObject[key] = value;
                    }
                    break;
                
                case 'decision_date':
                    // Convert to string first to handle the regex test
                    const dateValue = String(value);
                    // Check if it's just a year (4 digits)
                    if (/^\d{4}$/.test(dateValue)) {
                        const year = parseInt(dateValue, 10);
                        // Create a date range for the entire year
                        searchObject[key] = {
                            $gte: `${year}-01-01`,
                            $lte: `${year}-12-31`
                        };
                    } else {
                        // Direct match for full dates
                        searchObject[key] = value;
                    }
                    break;
                
                case 'decision_type':
                    searchObject['decision_type_fr'] = value;
                    break;

                case 'court':
                    searchObject['court_fr'] = { $regex: value, $options: 'i' };
                    break;

                case 'decision_outcome':
                case 'chamber':
                case 'case':
                case 'court_category':   
                case 'jurisdiction':
                case 'decision_recap':
                case 'decision_id':
                default:
                    // Default to exact match
                    searchObject[key] = value;
            }
        }
    });
    
    console.log("MongoDB query filters:", JSON.stringify(searchObject, null, 2));

    try {
        // Get the shared MongoDB connection
        const db = await getMongoDb();
        const collection: Collection = db.collection('decision_unified');
        
        // Execute the query and select only decision_id
        const results = await collection
            .find(searchObject)
            .project({ decision_id: 1, _id: 0 })  // Include decision_id, exclude _id
            .limit(50)  // Add a reasonable limit to prevent overwhelming results
            .toArray();
        
        console.log(`Found ${results.length} decision(s)`);
        
        // Format the response
        if (results.length === 0) {
            return JSON.stringify({
                success: true,
                query: toolArgs.query,
                filters: searchObject,
                count: 0,
                decision_ids: [],
                message: 'No decisions found matching the criteria'
            }, null, 2);
        }
        
        const decisionIds = results.map(doc => doc.decision_id).filter(id => id != null);
        
        return JSON.stringify({
            success: true,
            query: toolArgs.query,
            filters: searchObject,
            count: decisionIds.length,
            decision_ids: decisionIds,
            message: `Found ${decisionIds.length} decision(s) matching your criteria`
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