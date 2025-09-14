import { Redis } from 'ioredis';
import type { AIMessage } from "../types";
import { v4 as uuidv4 } from "uuid";

export type MessageWithMetaData = AIMessage & {
  id: string;
  createdAt: string;
};

type Data = {
  messages: MessageWithMetaData[];
}

// Initialize Redis client (singleton pattern)
let redisClient: Redis | null = null;

const getRedisClient = (): Redis => {
  if (!redisClient) {
    redisClient = new Redis({
      host: process.env.REDIS_HOST || 'localhost',
      port: parseInt(process.env.REDIS_PORT || '6379'),
      password: process.env.REDIS_PASSWORD,
      db: parseInt(process.env.REDIS_DB || '0'),
      retryStrategy: (times) => {
        const delay = Math.min(times * 50, 2000);
        return delay;
      },
    });

    redisClient.on('error', (err) => {
      console.error('Redis Client Error:', err);
    });

    redisClient.on('connect', () => {
      console.log('Redis Client Connected');
    });
  }
  return redisClient;
};

// Key for storing messages in Redis
const MESSAGES_KEY = 'chat:messages';
const MESSAGES_BACKUP_KEY = 'chat:messages:backup';

export const addMetadata = (message: AIMessage): MessageWithMetaData => ({
  ...message,
  id: uuidv4(),
  createdAt: new Date().toISOString(),
});

export const removeMetadata = (message: MessageWithMetaData): AIMessage => {
  const { id, createdAt, ...rest } = message;
  return rest;
};

// Replace getDb with getRedis for consistency with your existing code structure
export const getDb = async (): Promise<{ data: Data; write: () => Promise<void> }> => {
  const redis = getRedisClient();
  
  // Get current messages from Redis
  const messagesJson = await redis.get(MESSAGES_KEY);
  const messages: MessageWithMetaData[] = messagesJson ? JSON.parse(messagesJson) : [];
  
  // Return an object that mimics the lowdb structure
  return {
    data: { messages },
    write: async () => {
      // This write function will be called by addMessage and clearMessage
      // but the actual writing happens in those functions
      // This is here for API compatibility
    }
  };
};

export const addMessage = async (messages: AIMessage[]) => {
  const redis = getRedisClient();
  
  try {
    // Get existing messages
    const existingJson = await redis.get(MESSAGES_KEY);
    const existing: MessageWithMetaData[] = existingJson ? JSON.parse(existingJson) : [];
    
    // Add new messages with metadata
    const newMessages = messages.map(addMetadata);
    const allMessages = [...existing, ...newMessages];
    
    // Save to Redis with atomic operation
    const pipeline = redis.pipeline();
    
    // Save current as backup before updating
    if (existingJson) {
      pipeline.set(MESSAGES_BACKUP_KEY, existingJson);
      pipeline.expire(MESSAGES_BACKUP_KEY, 86400); // Keep backup for 24 hours
    }
    
    // Save updated messages
    pipeline.set(MESSAGES_KEY, JSON.stringify(allMessages));
    
    // Optional: Set TTL if you want messages to expire (e.g., 30 days)
    // pipeline.expire(MESSAGES_KEY, 30 * 24 * 60 * 60);
    
    await pipeline.exec();
    
    // Also save individual messages to a list for efficient pagination (optional)
    for (const msg of newMessages) {
      await redis.rpush(`${MESSAGES_KEY}:list`, JSON.stringify(msg));
    }
    
  } catch (error) {
    console.error('Error adding messages to Redis:', error);
    throw error;
  }
};

export const clearMessage = async (messages: AIMessage[] = []) => {
  const redis = getRedisClient();
  
  try {
    // Create backup before clearing
    const existingJson = await redis.get(MESSAGES_KEY);
    if (existingJson) {
      await redis.set(MESSAGES_BACKUP_KEY, existingJson);
      await redis.expire(MESSAGES_BACKUP_KEY, 86400); // Keep backup for 24 hours
    }
    
    // Clear messages
    const pipeline = redis.pipeline();
    pipeline.del(MESSAGES_KEY);
    pipeline.del(`${MESSAGES_KEY}:list`);
    await pipeline.exec();
    
    console.log('Messages cleared successfully');
  } catch (error) {
    console.error('Error clearing messages from Redis:', error);
    throw error;
  }
};

export const saveToolResponse = async (toolCallId: string, toolResponse: string) => {
  return addMessage([{ 
    role: 'tool', 
    tool_call_id: toolCallId, 
    content: toolResponse 
  }]);
};

export const getMessages = async (): Promise<AIMessage[]> => {
  const redis = getRedisClient();
  
  try {
    const messagesJson = await redis.get(MESSAGES_KEY);
    
    if (!messagesJson) {
      return [];
    }
    
    const messages: MessageWithMetaData[] = JSON.parse(messagesJson);
    return messages.map(removeMetadata);
    
  } catch (error) {
    console.error('Error getting messages from Redis:', error);
    // Try to recover from backup if main data is corrupted
    try {
      const backupJson = await redis.get(MESSAGES_BACKUP_KEY);
      if (backupJson) {
        const messages: MessageWithMetaData[] = JSON.parse(backupJson);
        console.log('Recovered messages from backup');
        return messages.map(removeMetadata);
      }
    } catch (backupError) {
      console.error('Error recovering from backup:', backupError);
    }
    return [];
  }
};

// Additional utility functions for Redis-specific operations

/**
 * Get messages with pagination
 */
export const getMessagesPaginated = async (
  limit: number = 50, 
  offset: number = 0
): Promise<AIMessage[]> => {
  const redis = getRedisClient();
  
  try {
    // If using list structure
    const messages = await redis.lrange(
      `${MESSAGES_KEY}:list`, 
      offset, 
      offset + limit - 1
    );
    
    return messages
      .map(msg => JSON.parse(msg) as MessageWithMetaData)
      .map(removeMetadata);
  } catch (error) {
    // Fallback to getting all messages and slicing
    const allMessages = await getMessages();
    return allMessages.slice(offset, offset + limit);
  }
};

/**
 * Get total message count
 */
export const getMessageCount = async (): Promise<number> => {
  const redis = getRedisClient();
  
  try {
    // Try list length first (more efficient)
    const count = await redis.llen(`${MESSAGES_KEY}:list`);
    if (count > 0) return count;
    
    // Fallback to parsing JSON
    const messagesJson = await redis.get(MESSAGES_KEY);
    if (messagesJson) {
      const messages: MessageWithMetaData[] = JSON.parse(messagesJson);
      return messages.length;
    }
    return 0;
  } catch (error) {
    console.error('Error getting message count:', error);
    return 0;
  }
};

/**
 * Search messages by content
 */
export const searchMessages = async (searchTerm: string): Promise<AIMessage[]> => {
  const messages = await getMessages();
  
  return messages.filter(msg => 
    msg.content && 
    typeof msg.content === 'string' && 
    msg.content.toLowerCase().includes(searchTerm.toLowerCase())
  );
};

/**
 * Get messages by role
 */
export const getMessagesByRole = async (role: string): Promise<AIMessage[]> => {
  const messages = await getMessages();
  return messages.filter(msg => msg.role === role);
};

/**
 * Restore from backup
 */
export const restoreFromBackup = async (): Promise<boolean> => {
  const redis = getRedisClient();
  
  try {
    const backupJson = await redis.get(MESSAGES_BACKUP_KEY);
    if (backupJson) {
      await redis.set(MESSAGES_KEY, backupJson);
      console.log('Successfully restored from backup');
      return true;
    }
    console.log('No backup found');
    return false;
  } catch (error) {
    console.error('Error restoring from backup:', error);
    return false;
  }
};

/**
 * Export messages to JSON file (for migration or backup)
 */
export const exportToJson = async (): Promise<Data> => {
  const redis = getRedisClient();
  
  try {
    const messagesJson = await redis.get(MESSAGES_KEY);
    const messages: MessageWithMetaData[] = messagesJson ? JSON.parse(messagesJson) : [];
    return { messages };
  } catch (error) {
    console.error('Error exporting to JSON:', error);
    return { messages: [] };
  }
};

/**
 * Import messages from JSON (for migration)
 */
export const importFromJson = async (data: Data): Promise<void> => {
  const redis = getRedisClient();
  
  try {
    // Backup current data first
    const currentJson = await redis.get(MESSAGES_KEY);
    if (currentJson) {
      await redis.set(`${MESSAGES_BACKUP_KEY}:import`, currentJson);
    }
    
    // Import new data
    await redis.set(MESSAGES_KEY, JSON.stringify(data.messages));
    
    // Rebuild list structure
    await redis.del(`${MESSAGES_KEY}:list`);
    for (const msg of data.messages) {
      await redis.rpush(`${MESSAGES_KEY}:list`, JSON.stringify(msg));
    }
    
    console.log(`Successfully imported ${data.messages.length} messages`);
  } catch (error) {
    console.error('Error importing from JSON:', error);
    throw error;
  }
};



/**
 * Clear all messages from Redis (complete reset)
 */
export const clearAllMessages = async (): Promise<void> => {
  const redis = getRedisClient();
  
  try {
    // Create backup before clearing
    const existingJson = await redis.get(MESSAGES_KEY);
    if (existingJson) {
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      await redis.set(`${MESSAGES_BACKUP_KEY}:${timestamp}`, existingJson);
      await redis.expire(`${MESSAGES_BACKUP_KEY}:${timestamp}`, 86400 * 7); // Keep for 7 days
    }
    
    // Clear all message-related keys
    const pipeline = redis.pipeline();
    
    // Clear main messages
    pipeline.del(MESSAGES_KEY);
    
    // Clear list structure
    pipeline.del(`${MESSAGES_KEY}:list`);
    
    // Clear any backups (optional - comment out if you want to keep backups)
    // const backupKeys = await redis.keys(`${MESSAGES_BACKUP_KEY}*`);
    // for (const key of backupKeys) {
    //   pipeline.del(key);
    // }
    
    await pipeline.exec();
    
    console.log('All messages cleared successfully');
  } catch (error) {
    console.error('Error clearing all messages from Redis:', error);
    throw error;
  }
};

/**
 * Reset conversation with system message
 */
export const resetConversation = async (systemPrompt?: string): Promise<void> => {
  const redis = getRedisClient();
  
  try {
    // Clear all existing messages
    await clearAllMessages();
    
    // Add system message if provided
    if (systemPrompt) {
      const systemMessage: AIMessage = {
        role: 'system',
        content: systemPrompt
      };
      await addMessage([systemMessage]);
      console.log('Conversation reset with system message');
    } else {
      console.log('Conversation reset (no system message)');
    }
  } catch (error) {
    console.error('Error resetting conversation:', error);
    throw error;
  }
};

/**
 * Clear messages but keep the last N messages
 */
export const truncateMessages = async (keepLast: number = 10): Promise<void> => {
  const redis = getRedisClient();
  
  try {
    const messagesJson = await redis.get(MESSAGES_KEY);
    if (!messagesJson) return;
    
    const messages: MessageWithMetaData[] = JSON.parse(messagesJson);
    
    if (messages.length <= keepLast) {
      console.log(`Only ${messages.length} messages exist, no truncation needed`);
      return;
    }
    
    // Keep system message (if exists) + last N messages
    const systemMessage = messages.find(m => m.role === 'system');
    const otherMessages = messages.filter(m => m.role !== 'system');
    
    const truncated = [
      ...(systemMessage ? [systemMessage] : []),
      ...otherMessages.slice(-keepLast)
    ];
    
    // Save truncated messages
    await redis.set(MESSAGES_KEY, JSON.stringify(truncated));
    
    // Rebuild list
    await redis.del(`${MESSAGES_KEY}:list`);
    for (const msg of truncated) {
      await redis.rpush(`${MESSAGES_KEY}:list`, JSON.stringify(msg));
    }
    
    console.log(`Truncated messages from ${messages.length} to ${truncated.length}`);
  } catch (error) {
    console.error('Error truncating messages:', error);
    throw error;
  }
};

/**
 * Clear all Redis data (nuclear option - clears everything in the database)
 * USE WITH CAUTION!
 */
export const clearAllRedisData = async (): Promise<void> => {
  const redis = getRedisClient();
  
  try {
    console.warn('⚠️  WARNING: Clearing ALL Redis data...');
    
    // Option 1: Clear only chat-related keys
    const chatKeys = await redis.keys('chat:*');
    if (chatKeys.length > 0) {
      await redis.del(...chatKeys);
      console.log(`Cleared ${chatKeys.length} chat-related keys`);
    }
    
    // Option 2: Clear entire database (uncomment if needed)
    // await redis.flushdb();
    // console.log('Cleared entire Redis database');
    
  } catch (error) {
    console.error('Error clearing Redis data:', error);
    throw error;
  }
};

/**
 * Get all backup keys
 */
export const listBackups = async (): Promise<string[]> => {
  const redis = getRedisClient();
  
  try {
    const backupKeys = await redis.keys(`${MESSAGES_BACKUP_KEY}*`);
    return backupKeys;
  } catch (error) {
    console.error('Error listing backups:', error);
    return [];
  }
};

/**
 * Restore from specific backup
 */
export const restoreFromSpecificBackup = async (backupKey: string): Promise<boolean> => {
  const redis = getRedisClient();
  
  try {
    const backupJson = await redis.get(backupKey);
    if (backupJson) {
      // Backup current before restore
      const currentJson = await redis.get(MESSAGES_KEY);
      if (currentJson) {
        await redis.set(`${MESSAGES_BACKUP_KEY}:before-restore`, currentJson);
      }
      
      // Restore
      await redis.set(MESSAGES_KEY, backupJson);
      
      // Rebuild list
      const messages: MessageWithMetaData[] = JSON.parse(backupJson);
      await redis.del(`${MESSAGES_KEY}:list`);
      for (const msg of messages) {
        await redis.rpush(`${MESSAGES_KEY}:list`, JSON.stringify(msg));
      }
      
      console.log(`Successfully restored from backup: ${backupKey}`);
      return true;
    }
    console.log(`Backup not found: ${backupKey}`);
    return false;
  } catch (error) {
    console.error('Error restoring from specific backup:', error);
    return false;
  }
};
/**
 * Clean up and close Redis connection (for graceful shutdown)
 */
export const closeRedisConnection = async (): Promise<void> => {
  if (redisClient) {
    await redisClient.quit();
    redisClient = null;
    console.log('Redis connection closed');
  }
};

// Handle process termination
process.on('SIGINT', async () => {
  await closeRedisConnection();
  process.exit(0);
});

process.on('SIGTERM', async () => {
  await closeRedisConnection();
  process.exit(0);
});