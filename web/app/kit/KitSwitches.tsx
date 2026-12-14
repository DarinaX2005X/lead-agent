"use client";
import { useState } from "react";
import { Switch } from "@/components/ui/Switch";

export function KitSwitches() {
  const [a, setA] = useState<0 | 1>(0);
  const [b, setB] = useState<0 | 1>(1);
  return (
    <div className="kit-switches">
      <Switch options={["Today", "Could be"]} value={a} onChange={setA} label="Which version to show" force={{ index: 1, state: "hover" }} />
      <Switch options={["Today", "Could be"]} value={b} onChange={setB} label="Which version to show" force={{ index: 1, state: "focus" }} />
    </div>
  );
}
