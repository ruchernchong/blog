import { expect, it } from "vitest";
import { createContext } from "./context.ts";
import { fakeKeychain } from "./test-context.ts";
import { tempHome, writeLog } from "./test-home.ts";
import { installedFiles, uninstall } from "./uninstall.ts";

const PLIST = "Library/LaunchAgents/dev.ruchern.agent-usage.plist";
const BINARY = ".local/bin/agent-usage";

/** Records what uninstalling would do. Nothing is unloaded or removed. */
function planned(answer = false, warning: string | null = null) {
  const home = tempHome();
  writeLog(home, PLIST, ["plist"]);
  writeLog(home, BINARY, ["binary"]);
  writeLog(home, ".config/agent-usage/device-id", ["kept"]);
  const output: string[] = [];
  const steps: string[] = [];
  const context = createContext(
    { HOME: home },
    undefined,
    fakeKeychain(),
    (line) => output.push(line),
  );
  const effects = {
    confirm: async () => {
      steps.push("confirm");
      return answer;
    },
    unload: () => {
      steps.push("unload");
      return warning;
    },
    remove: (path: string) => {
      steps.push(path.slice(home.length + 1));
    },
  };
  return { context, effects, home, output, steps };
}

it("should unload the agent, then remove only the plist and binary", async () => {
  const { context, effects, steps, output } = planned();
  await uninstall(context, { yes: true }, effects);
  expect(steps).toEqual(["unload", PLIST, BINARY]);
  expect(output).toContain("Uninstalled agent-usage.");
});

it("should go ahead only after a yes", async () => {
  const no = planned(false);
  await uninstall(no.context, {}, no.effects);
  expect(no.steps).toEqual(["confirm"]);
  expect(no.output.at(-1)).toBe("Nothing removed.");
  const yes = planned(true);
  await uninstall(yes.context, {}, yes.effects);
  expect(yes.steps).toEqual(["confirm", "unload", PLIST, BINARY]);
});

it("should still remove the files when unloading fails", async () => {
  const { context, effects, steps, output } = planned(true, "bootout failed");
  await uninstall(context, { yes: true }, effects);
  expect(output).toContain("warning: bootout failed");
  expect(steps).toHaveLength(3);
});

it("should list only what is there", () => {
  const home = tempHome();
  expect(installedFiles(home)).toEqual([]);
  writeLog(home, BINARY, ["binary"]);
  expect(installedFiles(home)).toEqual([`${home}/${BINARY}`]);
});
