import {z} from 'zod'
import type { ToolFn } from '../../types'

export const ArticleSearchToolDefinition = {
    name: "article_lookup",
    description: "Implement the logic to perform a MongoDB lookup in the law document collection based on the provided arguments.",
    parameters: z.object({
        query: z.string().describe("the original user query"),
        filters: z.object({
        language: z.string().optional(),
  }).describe("Structured parameters for the MongoDB search for a law document")
    })
}

type Args = z.infer<typeof ArticleSearchToolDefinition.parameters>

export const articleSearchTool: ToolFn<Args, string> = async ({ toolArgs}) => {
    return `MongoDB lookup executed with query: ${toolArgs.query} and filters: ${JSON.stringify(toolArgs.filters)}`;
}