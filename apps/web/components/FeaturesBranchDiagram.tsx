import { HowItWorksBridge } from "./HowItWorksBridge";

const USER_FLOWS = [
  { step: "01", title: "Connect a device" },
  { step: "02", title: "Publish a chat" },
  { step: "03", title: "Browse and buy" },
  { step: "04", title: "Use it with your agent" },
  { step: "05", title: "Fork work; share royalties" },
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
