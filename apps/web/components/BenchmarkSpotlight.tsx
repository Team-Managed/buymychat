import { PACK_BENCHMARK } from "../lib/benchmark-results";
import styles from "./BenchmarkSpotlight.module.css";

export function BenchmarkSpotlight() {
  const { suiteHeldOutPassPct: checks, suiteStrictSolves: solves, suiteMeanWebSearches: searches } = PACK_BENCHMARK;
  const tokenIncrease =
    ((PACK_BENCHMARK.suiteMedianTokens.pack - PACK_BENCHMARK.suiteMedianTokens.cold) /
      PACK_BENCHMARK.suiteMedianTokens.cold) *
    100;
  return (
    <section className={styles.section} id="benchmarks" aria-labelledby="benchmark-title">
      <div className={styles.content}>
        <div className={styles.heading}>
          <p className="eyebrow">Measured across {PACK_BENCHMARK.suiteTasks} tasks</p>
          <h2 id="benchmark-title">
            Less to rediscover.
            <br />
            <em>Measured with a coding agent.</em>
          </h2>
        </div>

        <div className={styles.metrics} aria-label={`Results across all ${PACK_BENCHMARK.suiteTasks} tasks`}>
          <div className={styles.metric}>
            <strong>{checks.pack}%</strong>
            <span>of hidden checks passed with a Pack ({checks.cold}% without)</span>
          </div>
          <div className={styles.metric}>
            <strong>{solves.pack}/{PACK_BENCHMARK.suiteRunsPerCondition}</strong>
            <span>runs fully solved with a Pack ({solves.cold}/{PACK_BENCHMARK.suiteRunsPerCondition} without)</span>
          </div>
        </div>

        <div className={styles.foot}>
          <p>
            {PACK_BENCHMARK.suiteRunsPerCondition} runs with a Pack and {PACK_BENCHMARK.suiteRunsPerCondition} without, across {PACK_BENCHMARK.suiteTasks} tasks, same model and prompt. With the Pack the agent searched the web half as often ({searches.pack} vs {searches.cold} times per run), and used {tokenIncrease.toFixed(0)}% more tokens.
          </p>
          <a className="text-link" href="/benchmarks">
            Explore all benchmarks <span aria-hidden="true">→</span>
          </a>
        </div>
      </div>
    </section>
  );
}
