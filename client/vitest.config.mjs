import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    setupFiles: ["./test/setup.js"],
    include: ["test/**/*.{test,spec}.{js,jsx}", "src/**/*.{test,spec}.{js,jsx}"],
    // Stop suite-owned timers/listeners before restoring shared browser APIs.
    sequence: { hooks: "stack" },
    // Each file renders the whole app in jsdom. With one worker per core the files compete for the CPU on a laptop
    // and slow tests miss their limits, though each passes on its own. Half the cores and a longer limit keep the
    // full run reliable; a test that really hangs still fails.
    maxWorkers: "50%",
    testTimeout: 15000,
  },
});
