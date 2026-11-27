import { getRemoteConfig, fetchAndActivate, getString } from 'firebase/remote-config'
import { z } from 'zod'
import { firebaseApp } from './config'
import { appCheck } from './app-check'

const defaultCloudModel = 'gemini-3.5-flash-lite'
const legacyCloudModels = new Set(['gemini-2.5-flash', 'gemini-3.5-flash', 'gemini-3.8-flash'])
const policy = z.object({
  max_local_tokens: z.number().int().positive().default(1200),
  local_enabled: z.boolean().default(true),
  cloud_model: z
    .string()
    .trim()
    .min(1)
    .default(defaultCloudModel)
    .transform(value => {
      const model = value.replace(/^models\//, '')
      return legacyCloudModels.has(model) ? defaultCloudModel : model
    }),
  enable_cross_quote_synthesis: z.boolean().default(true),
})
export type RoutingConfig = z.infer<typeof policy>
export const defaults = policy.parse({})

export async function routingConfig(): Promise<RoutingConfig> {
  try {
    const cached = await chrome.storage.local.get('routing_config')
    return policy.parse(cached.routing_config ?? {})
  } catch {
    return defaults
  }
}

export async function refreshRoutingConfig() {
  appCheck()
  const remote = getRemoteConfig(firebaseApp())
  remote.defaultConfig = { routing_config: JSON.stringify(defaults) }
  await fetchAndActivate(remote)
  const config = policy.parse(JSON.parse(getString(remote, 'routing_config')))
  await chrome.storage.local.set({ routing_config: config })
}
