import { PACK_BENCHMARK } from "../lib/benchmark-results";
import styles from "./BenchmarkSpotlight.module.css";

export function BenchmarkSpotlight() {
  const tokenReduction =
    ((PACK_BENCHMARK.cold.medianTokens - PACK_BENCHMARK.pack.medianTokens) /
      PACK_BENCHMARK.cold.medianTokens) *
    100;
  const timeReduction =
    ((PACK_BENCHMARK.cold.medianSeconds - PACK_BENCHMARK.pack.medianSeconds) /
      PACK_BENCHMARK.cold.medianSeconds) *
    100;
  return (
    <section className={styles.section} id="benchmarks" aria-labelledby="benchmark-title">
      <div className={styles.content}>
        <div className={styles.heading}>
          <p className="eyebrow">Featured result</p>
          <h2 id="benchmark-title">
            Less to rediscover.
            <br />
            <em>Measured with a coding agent.</em>
          </h2>
        </div>

        <div className={styles.metrics} aria-label="Featured positive results">
          <div className={styles.metric}>
            <strong>{tokenReduction.toFixed(1)}%</strong>
            <span>fewer median tokens</span>
          </div>
          <div className={styles.metric}>
            <strong>{timeReduction.toFixed(1)}%</strong>
            <span>faster median completion</span>
          </div>
        </div>

        <div className={styles.foot}>
          <p>
            Measured on one of {PACK_BENCHMARK.suiteTasks} tasks, the {PACK_BENCHMARK.featuredTask}: {PACK_BENCHMARK.featuredRunsPerCondition} runs without the Pack and {PACK_BENCHMARK.featuredRunsPerCondition} with it, same model and prompt. Full evaluation: {PACK_BENCHMARK.suiteRuns} task runs · {PACK_BENCHMARK.suiteTests} tests across all {PACK_BENCHMARK.suiteTasks} tasks.
          </p>
          <a className="text-link" href="/benchmarks">
            Explore all benchmarks <span aria-hidden="true">→</span>
          </a>
        </div>
      </div>
    </section>
  );
}
