import { HowItWorksBridge } from "./HowItWorksBridge";

const USER_FLOWS = [
  { step: "01", title: "Import and redact" },
  { step: "02", title: "Approve and publish" },
  { step: "03", title: "Sell to agents" },
];

export function FeaturesBranchDiagram() {
  return (
    <div className="how-bridge-landscape">
      <HowItWorksBridge />
      <ol className="how-flow-grid" aria-label="How BuyMyChat works">
        {USER_FLOWS.map((flow) => (
          <li className="how-flow-step" key={flow.step}>
            <div className="how-flow-label">
              <span className="how-flow-number">{flow.step}</span>
              <h3>{flow.title}</h3>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
