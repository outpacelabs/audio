"use client";

import {
	type FormEvent,
	type Ref,
	useEffect,
	useImperativeHandle,
	useRef,
	useState,
} from "react";

// basePath under which this app is served behind the Outpace preview gateway
// (e.g. "/audio"). Next does NOT prefix client fetch or window.location, so the
// POST target and the post-unlock redirect must carry it explicitly. Apps not
// served under a prefix leave NEXT_PUBLIC_BASE_PATH unset and nothing changes.
const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

/**
 * Join the basePath with an app-relative path, avoiding a double prefix.
 * Anything that is not a plain app-relative path ("//evil.com", "https://…")
 * falls back to "/", so `?next=` cannot redirect off-site.
 */
function withBase(path: string): string {
	const safe = /^\/(?![/\\])/.test(path) && !/[\t\n\r]/.test(path) ? path : "/";
	if (!BASE) return safe;
	if (safe === BASE || safe.startsWith(`${BASE}/`)) return safe;
	return `${BASE}${safe === "/" ? "" : safe}` || "/";
}

const EASE_OUT = "cubic-bezier(0.23, 1, 0.32, 1)";
const EASE_IN_OUT = "cubic-bezier(0.77, 0, 0.175, 1)";

export interface GateFormProps {
	/** Where to POST the password. Defaults to the basePath-aware "/api/gate". */
	action?: string;
	/** App-relative path to send the user after a correct password. Default "/". */
	next?: string;
	/** Optional ref for the password input. */
	inputRef?: Ref<HTMLInputElement | null>;
	/** Force a theme. Left out, the gate follows prefers-color-scheme. */
	theme?: "light" | "dark";
}

// The Outpace preview gate, as on outpacestudios.com/gate: the Outpace mark at
// the top, one borderless field and a square arrow button. A wrong password
// tints and shakes the field; a right one turns the arrow into a check, wipes
// the field away and grows the button over the screen before the redirect.
const CSS = `
.og-gate-root{position:relative;min-height:100dvh;box-sizing:border-box;display:flex;align-items:center;justify-content:center;padding:24px;background:#fafafa;color:rgba(23,23,23,0.92);font-family:var(--font-hn,"Helvetica Now Display"),"Helvetica Neue",Helvetica,Arial,sans-serif}
.og-gate-form{display:flex;flex-direction:column;align-items:center;gap:14px;text-align:center}
.og-gate-row{display:flex;align-items:center;gap:36px}
.og-gate-input{width:110px;box-sizing:border-box;border:none;background:none;color:rgba(23,23,23,0.92);padding:0;font:inherit;font-size:24px;font-weight:700;line-height:1.3;letter-spacing:-0.01em;outline:none}
.og-gate-input::placeholder{color:transparent}
.og-gate-field{position:relative;display:flex}
.og-gate-hint{position:absolute;inset:0;font-size:24px;font-weight:700;line-height:1.3;letter-spacing:-0.01em;white-space:nowrap;pointer-events:none;--og-dim:rgba(23,23,23,0.45);color:var(--og-dim)}
.og-gate-input[data-miss]{--og-tint:#b4474a;animation:og-gate-tint 900ms ease-in-out both}
.og-gate-input[data-ok]{--og-tint:#2f7d55;animation:og-gate-tint 700ms ease-in-out both}
@keyframes og-gate-tint{20%,70%{color:var(--og-tint)}}
.og-gate-field[data-miss]{animation:og-gate-shake 520ms cubic-bezier(0.37,0,0.63,1) both}
@keyframes og-gate-shake{18%{transform:translateX(-5px)}42%{transform:translateX(4px)}64%{transform:translateX(-2px)}84%{transform:translateX(1px)}}
@media (prefers-reduced-motion:reduce){.og-gate-top,.og-gate-form{animation-name:og-gate-fade}.og-gate-field[data-miss]{animation:none}}
@keyframes og-gate-fade{from{opacity:0}}
@supports (field-sizing:content){.og-gate-input{width:auto;field-sizing:content;min-width:2ch;max-width:min(260px,60vw)}}
.og-gate-go{flex:none;display:grid;place-items:center;width:42px;height:42px;box-sizing:border-box;padding:0;border:none;border-radius:var(--radius-button,4px);corner-shape:var(--corner-shape,round);position:relative;z-index:2;background:#ececec;color:rgba(23,23,23,0.5);cursor:pointer;transition:background-color var(--motion-hover,150ms) ease,color var(--motion-hover,150ms) ease,scale var(--motion-press,120ms) var(--ease-out,cubic-bezier(0.23,1,0.32,1))}
.og-gate-go:not(:disabled):active{scale:0.96}
.og-gate-go:hover,.og-gate-go:focus-visible{background:#e3e3e3;color:rgba(23,23,23,0.92);outline:none}
.og-gate-go:disabled{cursor:default}
.og-gate-go:disabled:not([data-ok]){opacity:0.6}
.og-gate-go path{transform-box:fill-box;transform-origin:center}
.og-gate-go svg{width:16px;height:16px}
.og-gate-top{position:absolute;top:32px;left:50%;translate:-50% 0;display:flex;align-items:center}
.og-gate-logo{display:block;width:34px;height:12px;fill:currentColor}
.og-gate-slash{margin:0 8px;font-size:14px;font-weight:700;line-height:1;opacity:0.4}
.og-gate-sr{display:block;width:35px;height:10px;fill:currentColor;opacity:0.7}
.og-gate-sr:is(.mark-yc,.mark-hf0){width:16px;height:16px}
.og-gate-sr.mark-hf0{width:22px;height:22px}
html:has(.og-gate-root) .site-loader{display:none}
.og-gate-top,.og-gate-form{animation:og-gate-in var(--motion-reveal,600ms) var(--ease-out,cubic-bezier(0.23,1,0.32,1)) 80ms both}
@keyframes og-gate-in{from{opacity:0;transform:translateY(8px)}}
.og-gate-title{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0}
.og-gate-error{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0}
@media (prefers-color-scheme:dark){
.og-gate-root:not([data-light]){background:#0a0a0a;color:rgba(255,255,255,0.92)}
.og-gate-root:not([data-light]) .og-gate-input{color:rgba(255,255,255,0.92)}
.og-gate-root:not([data-light]) .og-gate-hint{--og-dim:rgba(255,255,255,0.45)}
.og-gate-root:not([data-light]) .og-gate-input[data-miss]{--og-tint:#ffb4b6}
.og-gate-root:not([data-light]) .og-gate-input[data-ok]{--og-tint:#a7f0c8}
.og-gate-root:not([data-light]) .og-gate-go{background:#1e1e1e;color:rgba(255,255,255,0.55)}
.og-gate-root:not([data-light]) .og-gate-go:hover,.og-gate-root:not([data-light]) .og-gate-go:focus-visible{background:#2c2c2c;color:rgba(255,255,255,0.92)}
}
.og-gate-root[data-dark]{background:#0a0a0a;color:rgba(255,255,255,0.92)}
.og-gate-root[data-dark] .og-gate-input{color:rgba(255,255,255,0.92)}
.og-gate-root[data-dark] .og-gate-hint{--og-dim:rgba(255,255,255,0.45)}
.og-gate-root[data-dark] .og-gate-input[data-miss]{--og-tint:#ffb4b6}
.og-gate-root[data-dark] .og-gate-input[data-ok]{--og-tint:#a7f0c8}
.og-gate-root[data-dark] .og-gate-go{background:#1e1e1e;color:rgba(255,255,255,0.55)}
.og-gate-root[data-dark] .og-gate-go:hover,.og-gate-root[data-dark] .og-gate-go:focus-visible{background:#2c2c2c;color:rgba(255,255,255,0.92)}
`;

function OutpaceMark({ className }: { className?: string }) {
	return (
		<svg className={className} viewBox="0 0 34 12" aria-hidden="true">
			<path d="M16.6154 6C16.6154 2.68628 13.8258 0 10.3846 0H6.23078C2.7896 0 0 2.68628 0 6C0 9.31372 2.7896 12 6.23078 12H10.3846C13.8258 12 16.6154 9.31372 16.6154 6Z" />
			<path d="M16.6154 0H30.1153C31.836 0 33.2308 1.34316 33.2308 3C33.2308 4.65684 31.836 6 30.1153 6H22.8461C19.405 6 16.6154 3.31372 16.6154 0Z" />
			<path d="M24.9231 12C26.6436 12 28.0384 10.6569 28.0384 9C28.0384 7.34316 26.6436 6 24.9231 6H22.8461C19.405 6 16.6154 8.68628 16.6154 12H24.9231Z" />
		</svg>
	);
}

/**
 * Password prompt. Submits on Enter or with the arrow button. Posts to
 * /api/gate, then hard-navigates to `next` so the proxy re-runs against the
 * fresh cookie.
 */
export function GateForm({
	action = withBase("/api/gate"),
	next = "/",
	inputRef,
	theme,
}: GateFormProps) {
	const [password, setPassword] = useState("");
	const [error, setError] = useState(false);
	const [loading, setLoading] = useState(false);
	const [miss, setMiss] = useState(false);
	const [ok, setOk] = useState(false);
	const input = useRef<HTMLInputElement>(null);
	const field = useRef<HTMLDivElement>(null);
	const button = useRef<HTMLButtonElement>(null);
	const arrow = useRef<SVGPathElement>(null);
	const check = useRef<SVGPathElement>(null);

	useImperativeHandle<HTMLInputElement | null, HTMLInputElement | null>(inputRef, () => input.current, []);

	useEffect(() => input.current?.focus({ preventScroll: true }), []);

	// Typing anywhere on the page goes into the field.
	useEffect(() => {
		function onKey(e: KeyboardEvent) {
			const el = input.current;
			if (
				!el ||
				document.activeElement === el ||
				e.ctrlKey ||
				e.metaKey ||
				e.altKey ||
				e.isComposing ||
				(e.key.length !== 1 && e.key !== "Backspace") ||
				(e.target as Element | null)?.closest?.(
					"input, textarea, select, [contenteditable]",
				)
			)
				return;
			el.focus({ preventScroll: true });
			const end = el.value.length;
			el.setSelectionRange(end, end);
		}
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, []);

	async function onSubmit(e: FormEvent) {
		e.preventDefault();
		if (loading) return;
		setLoading(true);
		setError(false);
		try {
			const res = await fetch(action, {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ password }),
			});
			if (res.ok) return unlock();
		} catch {
			// fall through to error
		}
		setError(true);
		setLoading(false);
		setMiss(true);
	}

	async function unlock() {
		const go = () => window.location.assign(withBase(next));
		const [f, b, a, c] = [field.current, button.current, arrow.current, check.current];
		if (!f || !b || !a || !c || matchMedia("(prefers-reduced-motion: reduce)").matches)
			return go();
		setOk(true);
		const run = (el: Element, frames: Keyframe[], opts: KeyframeAnimationOptions) =>
			el
				.animate(frames, { fill: "forwards", ...opts })
				.finished.catch(() => {});

		// Arrow out, check in.
		run(a, [{ strokeDashoffset: 0 }, { strokeDashoffset: -1, opacity: 0 }], {
			duration: 220,
			easing: EASE_OUT,
		});
		await run(
			c,
			[
				{ strokeDashoffset: 1, opacity: 1 },
				{ strokeDashoffset: 0, opacity: 1 },
			],
			{ duration: 280, delay: 120, easing: EASE_OUT },
		);
		await new Promise((r) => setTimeout(r, 300));

		// Wipe the field away to the right.
		const width = f.getBoundingClientRect().width;
		const s = f.style;
		s.overflow = "hidden";
		s.maskImage = s.webkitMaskImage = "linear-gradient(90deg,#000 40%,transparent 60%)";
		s.maskSize = s.webkitMaskSize = "250% 100%";
		s.maskRepeat = s.webkitMaskRepeat = "no-repeat";
		await run(
			f,
			[
				{ width: `${width}px`, marginRight: "0px", filter: "blur(0px)", maskPosition: "0% 0", webkitMaskPosition: "0% 0" },
				{ width: "0px", marginRight: "-36px", filter: "blur(6px)", maskPosition: "100% 0", webkitMaskPosition: "100% 0" },
			],
			{ duration: 480, easing: EASE_IN_OUT },
		);

		// Check out, then the button grows over the screen.
		await run(
			c,
			[
				{ opacity: 1, transform: "scale(1)" },
				{ opacity: 0, transform: "scale(0.6)" },
			],
			{ duration: 160, easing: EASE_OUT },
		);
		const scale = (1.08 * Math.hypot(innerWidth, innerHeight)) / b.offsetWidth;
		await run(
			b,
			[{ transform: "scale(1) rotate(0deg)" }, { transform: `scale(${scale}) rotate(90deg)` }],
			{ duration: 660, easing: EASE_IN_OUT },
		);
		go();
	}

	const shake = (miss && password !== "") || undefined;

	return (
		<main
			className="og-gate-root"
			data-light={theme === "light" || undefined}
			data-dark={theme === "dark" || undefined}
		>
			{/* biome-ignore lint/security/noDangerouslySetInnerHtml: static scoped stylesheet */}
			<style dangerouslySetInnerHTML={{ __html: CSS }} />
			<div className="og-gate-top">
				<OutpaceMark className="og-gate-logo" />
			</div>
			<h1 className="og-gate-title">This preview is private</h1>
			<form className="og-gate-form" onSubmit={onSubmit}>
				<div className="og-gate-row">
					<div ref={field} className="og-gate-field" data-miss={shake}>
						<input
							ref={input}
							className="og-gate-input"
							type="text"
							name="password"
							autoComplete="current-password"
							autoFocus
							required
							readOnly={loading}
							data-miss={shake}
							data-ok={ok || undefined}
							onAnimationEnd={(e) => e.animationName === "og-gate-tint" && setMiss(false)}
							value={password}
							onChange={(e) => {
								setPassword(e.target.value);
								if (error) setError(false);
							}}
							placeholder="Password"
							aria-label="Password"
							aria-invalid={error}
						/>
						{password === "" && (
							<span className="og-gate-hint" aria-hidden="true">
								Password
							</span>
						)}
					</div>
					<button
						ref={button}
						className="og-gate-go"
						type="submit"
						aria-label="Enter"
						disabled={loading}
						data-ok={ok || undefined}
					>
						<svg
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							strokeWidth="2"
							strokeLinecap="round"
							strokeLinejoin="round"
							aria-hidden="true"
						>
							<path ref={arrow} d="M4 12H19M14 6L20 12L14 18" pathLength={1} strokeDasharray="1 2" />
							<path
								ref={check}
								d="M6 14.15L10.0321 18L18 7"
								pathLength={1}
								strokeDasharray="1 2"
								strokeDashoffset={1}
								opacity={0}
							/>
						</svg>
					</button>
				</div>
				<p className="og-gate-error" aria-live="polite">
					{error ? "Incorrect password. Try again." : ""}
				</p>
			</form>
		</main>
	);
}
