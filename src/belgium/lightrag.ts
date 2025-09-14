import {z} from 'zod'
import type { ToolFn } from '../../types'

export const lightRagSearchToolDefinition = {
    name: "lightrag_search",
    description: "Implement the logic to perform a lightrag search",
    parameters: z.object({}).describe("do not need parameters")
}

type Args = z.infer<typeof lightRagSearchToolDefinition.parameters>

export const lightRagSearch: ToolFn<Args, string> = async ({ toolArgs}) => {
    return `lightrag process goes here `;
}