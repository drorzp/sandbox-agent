import 'dotenv/config'
import { runAgent } from './src/agent'
import { SYSTEM } from './src/systemPrompt'
import { addMessage, clearAllRedisData, getMessages } from './src/memory'
import { tools } from './src/belgium'
import { MongoClient, Db } from 'mongodb'

// MongoDB connection singleton
let mongoClient: MongoClient | null = null;
let mongoDb: Db | null = null;

async function initializeMongoDB(): Promise<Db> {
    if (mongoDb) return mongoDb;
    
    try {
        const uri = process.env.MONGODB_URI || 'mongodb://lawyer:l123456@mongodb:27017/lawyers?authSource=admin';
        
        mongoClient = new MongoClient(uri, {
            maxPoolSize: 10,
            minPoolSize: 2,
            serverSelectionTimeoutMS: 5000,
        });
        
        await mongoClient.connect();
        console.log('Connected to MongoDB');
        
        // Get the database from the connection string or use 'lawyers' as default
        const dbName = uri.split('/')[3]?.split('?')[0] || 'lawyers';
        mongoDb = mongoClient.db(dbName);
        
        return mongoDb;
    } catch (error) {
        console.error('MongoDB connection error:', error);
        throw new Error(`Failed to connect to MongoDB: ${error}`);
    }
}

// Export getter for use in tool files
export const getMongoDb = async (): Promise<Db> => {
    if (!mongoDb) {
        mongoDb = await initializeMongoDB();
    }
    return mongoDb;
}

// Graceful shutdown handlers
const gracefulShutdown = async () => {
    console.log('\nStarting graceful shutdown...');
    
    if (mongoClient) {
        await mongoClient.close();
        console.log('MongoDB connection closed');
    }
    
    process.exit(0);
}

process.on('SIGINT', gracefulShutdown);
process.on('SIGTERM', gracefulShutdown);

// Main execution
async function main() {
    const userMessage = process.argv[2];
    
    if (!userMessage) {
        console.error('Please provide a message');
        process.exit(1);
    }
    
    try {
        // Initialize MongoDB connection once at startup
        await initializeMongoDB();
        console.log('MongoDB initialized successfully');
        
        // Clear Redis and set up initial message
        await clearAllRedisData();
        await addMessage([{ role: 'system', content: SYSTEM }]);
        
        // Run the agent
        await runAgent({ userMessage, tools });
        
    } catch (error) {
        console.error('Application error:', error);
        process.exit(1);
    } finally {
        // Optional: Close connection after agent completes
        // You might want to keep it open if running multiple queries
        if (mongoClient) {
            await mongoClient.close();
            console.log('MongoDB connection closed');
        }
    }
}

// Run the application
main().catch(error => {
    console.error('Unhandled error:', error);
    process.exit(1);
});