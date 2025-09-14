import type { ToolFn } from '../../types'
import { z } from 'zod'
import fetch from 'node-fetch'
export const redditToolDefinition = {
  name: 'reddit',
  description: 'get the latest posts from Reditt',
  parameters: z.object({}),
}

type Args = z.infer<typeof redditToolDefinition.parameters>

export const reddit: ToolFn<Args, string> = async ({ toolArgs }) => {
  const data = await fetch('https://www.reddit.com/r/nba/.json', {
    headers: {
      Accept: 'application/json',
    },
  }).then((res) => res.json())
  const relevantInfo = data.data.children.map((child: any) => ({
    title: child.data.title,
    link: child.data.url,
    subreddit: child.data.subreddit_name_prefixed,
    author: child.data.author,
    upvotes: child.data.ups,
  }))
  return JSON.stringify(relevantInfo, null, 2)
}
