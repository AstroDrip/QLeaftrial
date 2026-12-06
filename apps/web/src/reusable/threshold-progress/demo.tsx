import { useState } from "react";
import { ThresholdProgressProvider } from "./provider";
import { FreeDeliveryProgress } from "./FreeDeliveryProgress";
import { FreeDeliveryFlyer } from "./FreeDeliveryFlyer";

/** Standalone host example: no QLeaves cart, styles, routing or language provider. */
export function ThresholdProgressDemo() {
  const [total, setTotal] = useState(80);
  const [threshold, setThreshold] = useState(200);
  const [compact, setCompact] = useState(false);
  return <main style={{ maxWidth: 720, margin: "32px auto", padding: 16, fontFamily: "system-ui" }}>
    <h1>Reusable progress example</h1>
    <p>Independent demonstration. Amounts and copy belong to the host application.</p>
    <ThresholdProgressProvider total={total} threshold={threshold} currency="USD" language="en" copy={{ label: "Reward progress", subject: "your reward", unlockedLead: "You unlocked", remainingLead: amount => `Add ${amount} USD more for`, note: `Reward threshold: ${threshold} USD` }}>
      <FreeDeliveryProgress compact={compact} />
      <FreeDeliveryFlyer />
      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 24 }}>
        <button onClick={() => setTotal(value => value + 20)}>Add 20</button>
        <button onClick={() => setTotal(value => Math.max(0, value - 20))}>Remove 20</button>
        <button onClick={() => setTotal(0)}>Empty</button>
        <button data-fd-target="floating" onClick={() => setTotal(threshold)}>Reach goal</button>
        <label>Threshold <select value={threshold} onChange={event => setThreshold(Number(event.target.value))}><option value={100}>100</option><option value={200}>200</option><option value={500}>500</option></select></label>
        <label><input type="checkbox" checked={compact} onChange={event => setCompact(event.target.checked)} /> Compact</label>
      </div>
    </ThresholdProgressProvider>
  </main>;
}
