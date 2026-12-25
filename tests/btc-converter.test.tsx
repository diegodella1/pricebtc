// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BtcConverter } from "../src/client/components/btc-converter.js";

describe("BtcConverter", () => {
  it("converts live between BTC, sats, and active fiat currency", () => {
    render(<BtcConverter price={100_000} currency="USD" />);
    const btcInput = screen.getByLabelText("Amount in BTC") as HTMLInputElement;
    const satsInput = screen.getByLabelText("Amount in satoshis") as HTMLInputElement;
    const fiatInput = screen.getByLabelText("Amount in USD") as HTMLInputElement;

    expect(btcInput.value).toBe("1");
    expect(satsInput.value).toBe("100000000");
    expect(fiatInput.value).toBe("100000");

    fireEvent.change(fiatInput, { target: { value: "500" } });
    expect(btcInput.value).toBe("0.005");
    expect(satsInput.value).toBe("500000");

    fireEvent.click(screen.getByRole("button", { name: "100k sats" }));
    expect(satsInput.value).toBe("100000");
    expect(btcInput.value).toBe("0.001");
    expect(fiatInput.value).toBe("100");
  });
});
