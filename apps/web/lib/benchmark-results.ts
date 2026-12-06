export const PACK_BENCHMARK = {
  date: "December 6, 2026",
  suiteRuns: 30,
  suiteTests: 386,
  suiteCategories: 5,
  suiteRunsPerCondition: 15,
  suitePackActivationPct: 100,
  suiteMeanWebSearches: {
    cold: 1.67,
    pack: 0.8,
  },
  suiteCorePassPct: {
    cold: 85.87,
    pack: 91.55,
  },
  additionalPositiveResults: {
    additionalWallTimePct: 12.4,
    tokensPerCheck: {
      cold: 173_926,
      pack: 85_310,
    },
    heldOutGainsPp: [4.2, 4.8, 38.1],
    fullSolveGainsPp: [33.3, 66.7],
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
  },
  pack: {
    medianTokens: 406_079,
    medianSeconds: 80.5,
  },
} as const;
