export const PACK_BENCHMARK = {
  date: "December 6, 2026",
  // suite* numbers cover all five tasks (benchmarks/bmc-32/results.json, "suite"). cold and pack below are the
  // featured task alone, the one task of five where the Pack also saved tokens and time.
  featuredTask: "Hedera wallet flow",
  featuredRunsPerCondition: 3,
  suiteTasks: 5,
  suiteRuns: 30,
  suiteTests: 386,
  suiteAreas: 5,
  suiteRunsPerCondition: 15,
  suitePackActivationPct: 100,
  suiteMedianTokens: {
    cold: 283_083,
    pack: 406_079,
  },
  suiteMedianSeconds: {
    cold: 76.4,
    pack: 92,
  },
  suiteMeanWebSearches: {
    cold: 1.67,
    pack: 0.8,
  },
  suiteCorePassPct: {
    cold: 85.87,
    pack: 91.55,
  },
  suiteHeldOutPassPct: {
    cold: 81.1,
    pack: 87.4,
  },
  suiteStrictSolves: {
    cold: 5,
    pack: 7,
  },
  suitePassAtNPct: {
    cold: 40,
    pack: 60,
  },
  suitePassPowerNPct: {
    cold: 25.9,
    pack: 31.8,
  },
  suiteMergeReadyRuns: {
    cold: 5,
    pack: 7,
  },
  cold: {
    medianTokens: 660_657,
    medianSeconds: 99.7,
    tokensPerCheck: 173_926,
  },
  pack: {
    medianTokens: 406_079,
    medianSeconds: 80.5,
    tokensPerCheck: 85_310,
  },
} as const;
