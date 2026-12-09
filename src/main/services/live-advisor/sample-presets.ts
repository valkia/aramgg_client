import type { LiveAdvisorSamplePreset } from '../../../shared/live-advisor-types.ts'

export interface SamplePresetConfig {
  id: LiveAdvisorSamplePreset
  enemyChampions: number[]
  allyChampions: number[]
  gold: number
  gameTimeSeconds: number
}

const SAMPLE_PRESETS: Record<LiveAdvisorSamplePreset, SamplePresetConfig> = {
  'high-heal': {
    id: 'high-heal',
    enemyChampions: [16, 266, 36, 99, 51],
    allyChampions: [54, 117, 222, 63],
    gold: 1200,
    gameTimeSeconds: 480,
  },
  'heavy-ap-cc': {
    id: 'heavy-ap-cc',
    enemyChampions: [127, 32, 99, 63, 134],
    allyChampions: [516, 157, 16, 238],
    gold: 1500,
    gameTimeSeconds: 540,
  },
  'heavy-shield': {
    id: 'heavy-shield',
    enemyChampions: [117, 43, 40, 223, 51],
    allyChampions: [54, 222, 63, 157],
    gold: 1800,
    gameTimeSeconds: 600,
  },
  'heavy-frontline': {
    id: 'heavy-frontline',
    enemyChampions: [516, 36, 14, 57, 111],
    allyChampions: [99, 117, 222, 63],
    gold: 1800,
    gameTimeSeconds: 620,
  },
}

export const DEFAULT_SAMPLE_PRESET: LiveAdvisorSamplePreset = 'high-heal'

export function resolveSamplePresetConfig(preset?: LiveAdvisorSamplePreset | null): SamplePresetConfig {
  if (preset && Object.prototype.hasOwnProperty.call(SAMPLE_PRESETS, preset)) {
    return SAMPLE_PRESETS[preset]
  }
  return SAMPLE_PRESETS[DEFAULT_SAMPLE_PRESET]
}
