import { describe, expect, it } from "vitest";
import { parseZoomLink } from "@/lib/zoom/link";

describe("parseZoomLink", () => {
	it("con pwd se abre tal cual", () => {
		const url = "https://us02web.zoom.us/j/12345678901?pwd=abcDEF";
		expect(parseZoomLink(url)).toEqual({ url });
	});
	it("sin parámetros se abre tal cual", () => {
		expect(parseZoomLink(" https://zoom.us/j/12345678901 ")).toEqual({ url: "https://zoom.us/j/12345678901" });
	});
	it("con passcode: enlace sin el parámetro, código para copiar y enlace a la app", () => {
		expect(parseZoomLink("https://us02web.zoom.us/j/12345678901?passcode=4321ab")).toEqual({
			url: "https://us02web.zoom.us/j/12345678901",
			passcode: "4321ab",
			appUrl: "zoomus://zoom.us/join?confno=12345678901&pwd=4321ab",
		});
	});
	it("pwd gana a passcode (y se quita el passcode)", () => {
		expect(parseZoomLink("https://zoom.us/j/12345678901?pwd=x&passcode=1")).toEqual({ url: "https://zoom.us/j/12345678901?pwd=x" });
	});
	it("sin número de reunión no hay enlace a la app", () => {
		expect(parseZoomLink("https://zoom.us/my/salon?passcode=99")).toEqual({ url: "https://zoom.us/my/salon", passcode: "99" });
	});
	it("enlace personal (/my/) con passcode: se copia el código y se abre el enlace sin él", () => {
		expect(parseZoomLink("https://jworg.zoom.us/my/p6263294861?passcode=44811433")).toEqual({
			url: "https://jworg.zoom.us/my/p6263294861",
			passcode: "44811433",
		});
	});
	it("enlace con pwd cifrado: se abre tal cual", () => {
		const url = "https://jworg.zoom.us/j/84907901697?pwd=6zCuJp3HnraDQBypXjSXFNunatJ4WM.1";
		expect(parseZoomLink(url)).toEqual({ url });
	});
	it("texto que no es URL se deja igual", () => {
		expect(parseZoomLink("zoom")).toEqual({ url: "zoom" });
	});
});
