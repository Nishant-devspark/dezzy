import crypto from "crypto";
import fs from "fs";
import path from "path";
import os from "os";

export const NEW_TOOL_DECLARATIONS = [
  {
    name: "planAgentTask",
    description: "Multi-step autonomous agent task planner.",
    parameters: { type: "OBJECT", properties: { goal: { type: "STRING" }, steps: { type: "STRING" } }, required: ["goal", "steps"] },
  }
];