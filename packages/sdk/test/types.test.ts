import { describe, test, expect } from "bun:test";
import {
  createExportData,
  parseExportData,
  serializeExportData,
  type ExportableCardData,
} from "../src/types";

describe("ExportableCardData", () => {
  const sampleData: ExportableCardData = {
    address: "0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef",
    secretKey: "0xaabbccdd",
    instance: '{"salt":"0x01"}',
    tokenAddress: "0xdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef",
    operatorAddress: "0xfeedfeedfeedfeedfeedfeedfeedfeedfeedfeedfeedfeedfeedfeedfeedfeed",
  };

  test("createExportData builds correct structure", () => {
    const data = createExportData(
      sampleData.address,
      sampleData.secretKey,
      sampleData.instance,
      sampleData.tokenAddress,
      sampleData.operatorAddress,
    );
    expect(data).toEqual(sampleData);
  });

  test("serializeExportData produces valid JSON", () => {
    const json = serializeExportData(sampleData);
    const parsed = JSON.parse(json);
    expect(parsed.address).toBe(sampleData.address);
    expect(parsed.secretKey).toBe(sampleData.secretKey);
  });

  test("parseExportData round-trips with serializeExportData", () => {
    const json = serializeExportData(sampleData);
    const parsed = parseExportData(json);
    expect(parsed).toEqual(sampleData);
  });

  test("parseExportData throws on missing required fields", () => {
    expect(() => parseExportData('{}')).toThrow("Missing required field");
    expect(() => parseExportData('{"address":"0x1"}')).toThrow("Missing required field");
  });

  test("parseExportData throws on invalid JSON", () => {
    expect(() => parseExportData("not json")).toThrow();
  });
});
