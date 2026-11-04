import { describe, it, expect } from "vitest";
import { publicUrl, publicAddress } from "../desktop/web-reader.cjs";

describe("public web reader boundary", () => {
  it("accepts public URLs and preserves search parameters", () => {
    expect(publicUrl("https://example.com/products?a=1")).toBe("https://example.com/products?a=1");
    expect(publicAddress("8.8.8.8")).toBe(true);
    expect(publicAddress("2606:4700:4700::1111")).toBe(true);
  });
  it.each(["file:///C:/secret.txt", "javascript:alert(1)", "http://localhost", "http://127.0.0.1", "http://2130706433", "http://10.0.0.1", "http://172.16.0.1", "http://192.168.0.1", "http://169.254.169.254", "http://[::1]", "http://[::ffff:127.0.0.1]", "https://office.local", "https://u:p@example.com", "http://example.com:3000"])("rejects local or unsafe target %s", url => {
    expect(() => publicUrl(url)).toThrow();
  });
  it.each(["127.0.0.1", "10.1.2.3", "192.168.1.1", "172.31.1.1", "169.254.1.1", "100.64.1.1", "::1", "fe80::1", "fc00::1", "::ffff:7f00:1"])("rejects a private DNS answer %s", ip => {
    expect(publicAddress(ip)).toBe(false);
  });
});
