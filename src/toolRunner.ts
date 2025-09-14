import type OpenAI from "openai";
import { decisionSearchToolDefinition,decisionSearchTool } from "./belgium/decisionLookup";
import { documentSearchToolDefinition,documentSearchTool } from "./belgium/documentLookup";
import { ArticleSearchToolDefinition,articleSearchTool } from "./belgium/articleLookup";
import { lightRagSearchToolDefinition,lightRagSearch } from "./belgium/lightrag"; 
export const runTool = async (
    toolCall: OpenAI.Chat.Completions.ChatCompletionMessageToolCall,
    userMessage:string
    ) => {
        console.log('🎯 runTool called');
        console.log('📍 Tool name from OpenAI:', toolCall.function.name);
        console.log('📍 Tool arguments:', toolCall.function.arguments);
        const input = {userMessage,toolArgs:JSON.parse(toolCall.function.arguments || '{}')};
        switch (toolCall.function.name) {
            case decisionSearchToolDefinition.name:
                return decisionSearchTool(input);
            case documentSearchToolDefinition.name:
                return documentSearchTool(input);
            case ArticleSearchToolDefinition.name:
                return articleSearchTool(input);
            case lightRagSearchToolDefinition.name:
                return lightRagSearch(input);
            default:
                return `Never run this tool: ${toolCall.function.name}`
        }
    }