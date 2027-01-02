"use client";

import { useState } from "react";
import Dashboard from "./dashboard";
import { RootBoundary } from "./error-boundary";

export default function Page() {
  const [generation, setGeneration] = useState(0);
  return (
    <RootBoundary onReload={() => setGeneration((value) => value + 1)}>
      <Dashboard key={generation} />
    </RootBoundary>
  );
}
