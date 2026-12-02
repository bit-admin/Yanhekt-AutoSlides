import { describe, expect, it } from "vitest";
import { normalizePlacement, parseTrace, pathVerdict, placementNote, workerRow } from "./connectionReport";
import { readPlacementRegion, resolvePlacement } from "./placement";
import { readRdap } from "./rdap";

const pinned = resolvePlacement("aws:ap-east-1");
const names = { country: "China", host: "web.example" };

describe("placement", () => {
  it("reads the region out of a commented wrangler config", () => {
    const jsonc = `{
      // a comment with "quotes"
      "name": "x", /* block */ "placement": { "region": "aws:ap-east-1", },
    }`;
    expect(readPlacementRegion(jsonc)).toBe("aws:ap-east-1");
    expect(readPlacementRegion("{}")).toBeNull();
  });

  it("names the production pin and survives a check of what the build compiled in", () => {
    expect(pinned).toMatchObject({ pinned: true, colo: "HKG", city: "Hong Kong", closestToOrigin: true });
    expect(normalizePlacement(pinned)).toEqual(pinned);
    expect(normalizePlacement(resolvePlacement(null))).toMatchObject({ pinned: false, region: null });
    expect(normalizePlacement({})).toBeNull();
  });
});

describe("trace", () => {
  it("parses the trace lines", () => {
    expect(parseTrace("ip=192.0.2.1\nloc=CN\r\ncolo=AMS\nbad\n")).toEqual({ ip: "192.0.2.1", loc: "CN", colo: "AMS" });
  });
});

describe("path verdict", () => {
  it("describes route length without treating it as a playback result", () => {
    expect(pathVerdict("CN", "HKG", pinned, names)).toMatchObject({ tone: "ok", key: "path.atWorkerShortest" });
    expect(pathVerdict("CN", "SIN", pinned, names)).toMatchObject({ tone: "ok", key: "path.pinnedNear" });
    const far = pathVerdict("CN", "AMS", pinned, names);
    expect(far).toMatchObject({ tone: "warn", key: "path.pinnedFar" });
    expect(far.params).toMatchObject({ city: "Amsterdam", pin: "Hong Kong", host: "web.example" });
    expect(pathVerdict("CN", "AMS", null, names)).toMatchObject({ tone: "muted", key: "path.unknownWorker" });
    expect(pathVerdict("CN", "", pinned, names)).toMatchObject({ tone: "muted", key: "path.unknownEdgePinned" });
    expect(pathVerdict("CN", "SHA", pinned, names).key).toBe("path.impossible");
  });

  it("judges an unpinned Worker by where the viewer entered", () => {
    const unpinned = resolvePlacement(null);
    expect(pathVerdict("CN", "HKG", unpinned, names).key).toBe("path.unpinnedShortest");
    expect(pathVerdict("CN", "NRT", unpinned, names).key).toBe("path.unpinnedNear");
    expect(pathVerdict("CN", "AMS", unpinned, names)).toMatchObject({ tone: "warn", key: "path.unpinnedFar" });
    expect(placementNote(unpinned).key).toBe("placement.unpinned");
    expect(workerRow(unpinned, "AMS")).toEqual({ kind: "edge", label: "Amsterdam (AMS)" });
  });

  it("explains the pin", () => {
    expect(placementNote(pinned)).toEqual({ key: "placement.pinnedClosest", params: { pin: "Hong Kong" } });
    expect(placementNote(resolvePlacement("aws:ap-northeast-1"))).toEqual({
      key: "placement.pinnedOther",
      params: { pin: "Tokyo", closest: "Hong Kong" },
    });
    expect(placementNote(resolvePlacement("aws:eu-west-1")).key).toBe("placement.pinnedUnnamed");
    expect(workerRow(pinned, "AMS")).toEqual({ kind: "pinned", label: "Hong Kong (HKG)", region: "aws:ap-east-1" });
  });
});

describe("rdap", () => {
  it("flattens a network record and orders contacts abuse first", () => {
    const record = readRdap(
      {
        port43: "whois.apnic.net",
        name: "EXAMPLE-NET",
        country: "cn",
        handle: "192.0.2.0 - 192.0.2.255",
        startAddress: "192.0.2.0",
        endAddress: "192.0.2.255",
        cidr0_cidrs: [{ v4prefix: "192.0.2.0", length: 24 }],
        remarks: [{ title: "description", description: ["Example <Network>"] }],
        status: ["active"],
        entities: [
          { roles: ["technical"], handle: "T1" },
          {
            roles: ["abuse"],
            vcardArray: ["vcard", [["fn", {}, "text", "Abuse Desk"], ["email", {}, "text", "abuse@example.test"]]],
          },
        ],
      },
      "en",
      (role) => role.toUpperCase(),
      (code) => (code === "CN" ? "China" : code),
    );
    expect(record.rir).toBe("APNIC");
    expect(record.rows.map((r) => r.label)).toEqual(["name", "network", "country", "range", "status"]);
    expect(record.rows.find((r) => r.label === "country")?.values[0].text).toBe("China (CN)");
    // Text stays text: the page renders it escaped.
    expect(record.rows.find((r) => r.label === "network")?.values[0].text).toBe("Example <Network>");
    expect(record.contacts[0][0]).toEqual({ label: "roles", values: [{ text: "ABUSE" }] });
    expect(record.contacts[0].at(-1)).toEqual({
      label: "email",
      values: [{ text: "abuse@example.test", href: "mailto:abuse@example.test" }],
    });
  });
});
