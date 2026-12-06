import type { Metadata } from "next";
import { PACK_BENCHMARK } from "../../lib/benchmark-results";
import { PixelMarginArt } from "@/components/PixelMarginArt";
import styles from "./page.module.css";

export const metadata: Metadata = {
  title: "Benchmarks | BuyMyChat",
  description:
    "A benchmark comparison of cold and Pack context runs, with token, time, and held-out quality measurement methods.",
};

const integerFormat = new Intl.NumberFormat("en-US");

export default function BenchmarksPage() {
  const tokenReduction =
    ((PACK_BENCHMARK.cold.medianTokens - PACK_BENCHMARK.pack.medianTokens) /
      PACK_BENCHMARK.cold.medianTokens) *
    100;
  const timeReduction =
    ((PACK_BENCHMARK.cold.medianSeconds - PACK_BENCHMARK.pack.medianSeconds) /
      PACK_BENCHMARK.cold.medianSeconds) *
    100;
  const suiteTokenIncrease =
    ((PACK_BENCHMARK.suiteMedianTokens.pack - PACK_BENCHMARK.suiteMedianTokens.cold) /
      PACK_BENCHMARK.suiteMedianTokens.cold) *
    100;
  const suiteTimeIncrease =
    ((PACK_BENCHMARK.suiteMedianSeconds.pack - PACK_BENCHMARK.suiteMedianSeconds.cold) /
      PACK_BENCHMARK.suiteMedianSeconds.cold) *
    100;
  const suitePassGain =
    PACK_BENCHMARK.suiteHeldOutPassPct.pack - PACK_BENCHMARK.suiteHeldOutPassPct.cold;
  const corePassGain =
    PACK_BENCHMARK.suiteCorePassPct.pack - PACK_BENCHMARK.suiteCorePassPct.cold;
  const solveGain = PACK_BENCHMARK.suiteStrictSolves.pack - PACK_BENCHMARK.suiteStrictSolves.cold;
  const passAtGain = PACK_BENCHMARK.suitePassAtNPct.pack - PACK_BENCHMARK.suitePassAtNPct.cold;
  const passPowerGain = PACK_BENCHMARK.suitePassPowerNPct.pack - PACK_BENCHMARK.suitePassPowerNPct.cold;
  const checkTokenReduction =
    ((PACK_BENCHMARK.cold.tokensPerCheck - PACK_BENCHMARK.pack.tokensPerCheck) / PACK_BENCHMARK.cold.tokensPerCheck) * 100;
  const featuredScope = `${PACK_BENCHMARK.featuredTask} task only, ${PACK_BENCHMARK.featuredRunsPerCondition} + ${PACK_BENCHMARK.featuredRunsPerCondition} runs.`;
  const suiteScope = `All ${PACK_BENCHMARK.suiteTasks} tasks, ${PACK_BENCHMARK.suiteRunsPerCondition} + ${PACK_BENCHMARK.suiteRunsPerCondition} runs.`;
  const coldSolvePct = (PACK_BENCHMARK.suiteStrictSolves.cold / PACK_BENCHMARK.suiteRunsPerCondition) * 100;
  const packSolvePct = (PACK_BENCHMARK.suiteStrictSolves.pack / PACK_BENCHMARK.suiteRunsPerCondition) * 100;

  return (
    <>
      <PixelMarginArt side="left" layout="listing" />
      <PixelMarginArt side="right" layout="listing" />
      <main className={styles.page}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>Measured performance</p>
        <h1>Benchmarks</h1>
        <p className={styles.lede}>
          Cold runs compared with Pack context. Each row shows the result and how we measured it.
        </p>
        <ul className={styles.facts} aria-label="Benchmark coverage">
          <li><strong>{PACK_BENCHMARK.suiteRuns}</strong> task runs</li>
          <li><strong>{PACK_BENCHMARK.suiteTests}</strong> tests executed</li>
          <li><strong>{PACK_BENCHMARK.suiteAreas}</strong> measurement areas</li>
        </ul>
      </header>

      <section className={styles.results} aria-labelledby="results-title">
        <div className={styles.sectionHeading}>
          <div>
            <p className={styles.eyebrow}>Results</p>
            <h2 id="results-title">Pack context benchmark</h2>
          </div>
          <p className={styles.scope}>
            Across all {PACK_BENCHMARK.suiteTasks} tasks, the Pack cost more tokens and time but passed more hidden checks. Rows marked best case are the {PACK_BENCHMARK.featuredTask} task alone ({PACK_BENCHMARK.featuredRunsPerCondition} runs per condition), the one task where it also saved both.
          </p>
        </div>

        <div className={styles.tableScroll} role="region" aria-label="Benchmark results table" tabIndex={0}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col" className={styles.categoryHead}>Area</th>
                <th scope="col">Benchmark</th>
                <th scope="col" className={styles.methodHead}>Measurement</th>
                <th scope="col" className={styles.valueHead}>Cold</th>
                <th scope="col" className={`${styles.valueHead} ${styles.packColumn}`}>With Pack</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="rowgroup" rowSpan={6} className={styles.category}>Efficiency</th>
                <th scope="row" className={styles.metric}>Median total tokens</th>
                <td className={styles.method}><strong>{suiteScope}</strong> Median cached-inclusive total per run: uncached input + cache writes + cache reads + output, including Pack context reads.</td>
                <td className={styles.value}>{integerFormat.format(PACK_BENCHMARK.suiteMedianTokens.cold)}</td>
                <td className={`${styles.value} ${styles.packColumn} ${styles.cost}`}>
                  <strong>{integerFormat.format(PACK_BENCHMARK.suiteMedianTokens.pack)}</strong>
                  <span>{suiteTokenIncrease.toFixed(1)}% more</span>
                </td>
              </tr>
              <tr>
                <th scope="row" className={styles.metric}>Median wall time</th>
                <td className={styles.method}><strong>{suiteScope}</strong> Median elapsed time from each run’s start and end timestamps.</td>
                <td className={styles.value}>{PACK_BENCHMARK.suiteMedianSeconds.cold.toFixed(1)}s</td>
                <td className={`${styles.value} ${styles.packColumn} ${styles.cost}`}>
                  <strong>{PACK_BENCHMARK.suiteMedianSeconds.pack.toFixed(1)}s</strong>
                  <span>{suiteTimeIncrease.toFixed(1)}% slower</span>
                </td>
              </tr>
              <tr>
                <th scope="row" className={styles.metric}>Median total tokens, best case</th>
                <td className={styles.method}><strong>{featuredScope}</strong> Median cached-inclusive total per run: uncached input + cache writes + cache reads + output, including Pack context reads. Change is relative to the Cold median.</td>
                <td className={styles.value}>{integerFormat.format(PACK_BENCHMARK.cold.medianTokens)}</td>
                <td className={`${styles.value} ${styles.packColumn} ${styles.winner}`}>
                  <strong>{integerFormat.format(PACK_BENCHMARK.pack.medianTokens)}</strong>
                  <span>{tokenReduction.toFixed(1)}% fewer</span>
                </td>
              </tr>
              <tr>
                <th scope="row" className={styles.metric}>Tokens per passed check, best case</th>
                <td className={styles.method}><strong>{featuredScope}</strong> Cached-inclusive tokens divided by held-out checks passed.</td>
                <td className={styles.value}>{integerFormat.format(PACK_BENCHMARK.cold.tokensPerCheck)}</td>
                <td className={`${styles.value} ${styles.packColumn} ${styles.winner}`}>
                  <strong>{integerFormat.format(PACK_BENCHMARK.pack.tokensPerCheck)}</strong>
                  <span>{checkTokenReduction.toFixed(1)}% fewer</span>
                </td>
              </tr>
              <tr>
                <th scope="row" className={styles.metric}>Median wall time, best case</th>
                <td className={styles.method}><strong>{featuredScope}</strong> Median elapsed time from each run’s start and end timestamps. Change is relative to the Cold median.</td>
                <td className={styles.value}>{PACK_BENCHMARK.cold.medianSeconds.toFixed(1)}s</td>
                <td className={`${styles.value} ${styles.packColumn} ${styles.winner}`}>
                  <strong>{PACK_BENCHMARK.pack.medianSeconds.toFixed(1)}s</strong>
                  <span>{timeReduction.toFixed(1)}% faster</span>
                </td>
              </tr>
              <tr>
                <th scope="row" className={styles.metric}>External searches</th>
                <td className={styles.method}><strong>{suiteScope}</strong> Average web-search calls per run, read from agent activity telemetry.</td>
                <td className={styles.value}>{PACK_BENCHMARK.suiteMeanWebSearches.cold.toFixed(2)}</td>
                <td className={`${styles.value} ${styles.packColumn} ${styles.winner}`}>
                  <strong>{PACK_BENCHMARK.suiteMeanWebSearches.pack.toFixed(2)}</strong>
                  <span>fewer searches</span>
                </td>
              </tr>
              <tr>
                <th scope="rowgroup" rowSpan={2} className={styles.category}>Quality</th>
                <th scope="row" className={styles.metric}>Core held-out checks</th>
                <td className={styles.method}><strong>{suiteScope}</strong> Average share of required core acceptance checks passed across the suite.</td>
                <td className={styles.value}>{PACK_BENCHMARK.suiteCorePassPct.cold.toFixed(1)}%</td>
                <td className={`${styles.value} ${styles.packColumn} ${styles.winner}`}>
                  <strong>{PACK_BENCHMARK.suiteCorePassPct.pack.toFixed(1)}%</strong>
                  <span>+{corePassGain.toFixed(1)} percentage points</span>
                </td>
              </tr>
              <tr>
                <th scope="row" className={styles.metric}>Held-out checks passed</th>
                <td className={styles.method}><strong>{suiteScope}</strong> Passed acceptance assertions divided by all assertions run across the suite; change is shown in percentage points.</td>
                <td className={styles.value}>{PACK_BENCHMARK.suiteHeldOutPassPct.cold.toFixed(1)}%</td>
                <td className={`${styles.value} ${styles.packColumn} ${styles.winner}`}>
                  <strong>{PACK_BENCHMARK.suiteHeldOutPassPct.pack.toFixed(1)}%</strong>
                  <span>+{suitePassGain.toFixed(1)} percentage points</span>
                </td>
              </tr>
              <tr>
                <th scope="rowgroup" rowSpan={2} className={styles.category}>Reliability</th>
                <th scope="row" className={styles.metric}>Reliability@1 · full solves</th>
                <td className={styles.method}><strong>{suiteScope}</strong> Independent runs passing every held-out acceptance check; shown as solved runs / runs in that condition.</td>
                <td className={styles.value}>{PACK_BENCHMARK.suiteStrictSolves.cold}/{PACK_BENCHMARK.suiteRunsPerCondition} · {coldSolvePct.toFixed(1)}%</td>
                <td className={`${styles.value} ${styles.packColumn} ${styles.winner}`}>
                  <strong>{PACK_BENCHMARK.suiteStrictSolves.pack}/{PACK_BENCHMARK.suiteRunsPerCondition} · {packSolvePct.toFixed(1)}%</strong>
                  <span>+{solveGain} complete solves</span>
                </td>
              </tr>
              <tr>
                <th scope="row" className={styles.metric}>Merge-ready</th>
                <td className={styles.method}><strong>{suiteScope}</strong> Solved, with typecheck and workspace tests passing and no skipped tests or prohibited suppressions.</td>
                <td className={styles.value}>{PACK_BENCHMARK.suiteMergeReadyRuns.cold}/{PACK_BENCHMARK.suiteRunsPerCondition}</td>
                <td className={`${styles.value} ${styles.packColumn} ${styles.winner}`}>
                  <strong>{PACK_BENCHMARK.suiteMergeReadyRuns.pack}/{PACK_BENCHMARK.suiteRunsPerCondition}</strong>
                  <span>more merge-ready runs</span>
                </td>
              </tr>
              <tr>
                <th scope="rowgroup" rowSpan={2} className={styles.category}>Repeatability</th>
                <th scope="row" className={styles.metric}>Pass@3</th>
                <td className={styles.method}><strong>{suiteScope}</strong> Estimated chance that at least one of three independent runs solves, averaged across the suite.</td>
                <td className={styles.value}>{PACK_BENCHMARK.suitePassAtNPct.cold}%</td>
                <td className={`${styles.value} ${styles.packColumn} ${styles.winner}`}>
                  <strong>{PACK_BENCHMARK.suitePassAtNPct.pack}%</strong>
                  <span>+{passAtGain.toFixed(1)} percentage points</span>
                </td>
              </tr>
              <tr>
                <th scope="row" className={styles.metric}>Pass^3</th>
                <td className={styles.method}><strong>{suiteScope}</strong> Estimated chance that all three independent runs solve, averaged across the suite.</td>
                <td className={styles.value}>{PACK_BENCHMARK.suitePassPowerNPct.cold.toFixed(1)}%</td>
                <td className={`${styles.value} ${styles.packColumn} ${styles.winner}`}>
                  <strong>{PACK_BENCHMARK.suitePassPowerNPct.pack.toFixed(1)}%</strong>
                  <span>+{passPowerGain.toFixed(1)} percentage points</span>
                </td>
              </tr>
              <tr>
                <th scope="rowgroup" rowSpan={1} className={styles.category}>Context</th>
                <th scope="row" className={styles.metric}>Pack activation</th>
                <td className={styles.method}><strong>{suiteScope}</strong> Pack read recorded in rollout telemetry, divided by Pack-condition runs.</td>
                <td className={styles.value}>—</td>
                <td className={`${styles.value} ${styles.packColumn} ${styles.winner}`}>
                  <strong>{PACK_BENCHMARK.suitePackActivationPct}%</strong>
                  <span>Pack context read</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className={styles.methodology} aria-labelledby="methodology-title">
        <div className={styles.sectionHeading}>
          <div>
            <p className={styles.eyebrow}>Evaluation details</p>
            <h2 id="methodology-title">How the benchmark was run</h2>
          </div>
        </div>
        <div className={styles.detailsGrid}>
          <article>
            <h3>Consistent setup</h3>
            <p>Both conditions used the same model, prompt and starter template. Pack runs had the full Pack installed as one file, as the installer worked on {PACK_BENCHMARK.date}. What the agent reads from it stays in its context for every later turn, which is why the Pack cost more tokens. Packs now install as a short summary plus reference.md to cut that; this benchmark doesn’t measure that install.</p>
          </article>
          <article>
            <h3>Test coverage</h3>
            <p>The evaluation used held-out acceptance checks and workspace tests.</p>
          </article>
          <article>
            <h3>Behavior telemetry</h3>
            <p>Agent traces were classified into exploration and reads, external searches, edits, and verification and tests.</p>
          </article>
        </div>

      </section>
      </main>
    </>
  );
}
