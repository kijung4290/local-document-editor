import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { PropertyParamField } from "@/components/editor/panels/properties/components/property-param-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import type { ParamValues } from "@/params";
import { downloadBlob } from "@/utils/browser";
import { AI_GUIDE, NEW_EFFECT, NEW_SCRIPT, NEW_TRANSITION } from "./guide";
import { parseCode } from "./parse";
import { closeEditor, getCode, removeCode, saveCode, useCodeStore } from "./store";
import { CodeThumb } from "./thumb";

export function CodeEditorDialog() {
	const editing = useCodeStore((state) => state.editing);
	return editing ? <CodeEditor key={editing.type ?? "new"} type={editing.type} initial={editing.code} /> : null;
}

function CodeEditor({ type, initial }: { type: string | null; initial: string }) {
	const [code, setCode] = useState(initial);
	const [savedCode, setSavedCode] = useState(type ? initial : null);
	const [params, setParams] = useState<ParamValues>({});
	const [runError, setRunError] = useState<string | null>(null);
	const [confirming, setConfirming] = useState(false);
	const gutterRef = useRef<HTMLDivElement>(null);
	const fileRef = useRef<HTMLInputElement>(null);
	const own = type !== null && getCode(type)?.builtIn === false;

	const { parsed, parseError } = useMemo(() => {
		try {
			return { parsed: parseCode(code), parseError: null };
		} catch (error) {
			return { parsed: null, parseError: error instanceof Error ? error.message : String(error) };
		}
	}, [code]);
	// 한 글자마다 셰이더와 작업자를 새로 만들지 않도록 입력이 잠깐 멈추면 그립니다.
	const [shown, setShown] = useState({ code, parsed });
	useEffect(() => {
		const timer = setTimeout(() => setShown({ code, parsed }), 250);
		return () => clearTimeout(timer);
	}, [code, parsed]);
	const error = parseError ?? runError;
	const dirty = code !== (savedCode ?? initial);

	const change = (next: string) => {
		setCode(next);
		setRunError(null);
	};
	const save = () => {
		try {
			const saved = saveCode(own ? type : null, code);
			setSavedCode(code);
			toast.success(own ? "고친 내용을 저장했습니다. 이 효과를 쓴 곳에 모두 반영됩니다." : "내가 만든 것에 저장했습니다.");
			if (!own) useCodeStore.setState({ editing: { type: saved, code } });
		} catch (reason) {
			toast.error("저장하지 못했습니다.", { description: reason instanceof Error ? reason.message : String(reason) });
		}
	};
	const close = () => {
		if (dirty && !confirming) setConfirming(true);
		else closeEditor();
	};

	return (
		<Dialog open onOpenChange={(open) => !open && close()}>
			<DialogContent
				className="flex h-[86vh] max-h-[760px] w-[94vw] max-w-6xl flex-col gap-0 p-0"
				onKeyDown={(event) => {
					// 편집기 단축키(자르기, 재생 등)가 코드 입력에 끼어들지 않게 합니다.
					event.stopPropagation();
					if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
						event.preventDefault();
						if (!error) save();
					}
				}}
			>
				<header className="flex shrink-0 flex-col gap-1 border-b px-5 py-4 pr-14">
					<DialogTitle>{own ? "효과 코드 고치기" : type ? "기본 효과 코드 (고쳐서 내 것으로 저장)" : "코드로 효과 만들기"}</DialogTitle>
					<DialogDescription>화면 효과와 전환은 GLSL, 글자와 도형 움직임은 자바스크립트로 씁니다. 적는 대로 오른쪽에 바로 보입니다.</DialogDescription>
				</header>
				<div className="flex min-h-0 flex-1">
					<div className="flex min-w-0 flex-1 flex-col border-r">
						<div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b px-3 py-2">
							{!type && (
								<>
									<span className="text-muted-foreground mr-1 text-xs">시작 틀</span>
									{[
										["화면 효과", NEW_EFFECT],
										["전환", NEW_TRANSITION],
										["글자·도형", NEW_SCRIPT],
									].map(([label, template]) => (
										<Button key={label} size="sm" variant={code === template ? "secondary" : "ghost"} onClick={() => change(template)}>
											{label}
										</Button>
									))}
								</>
							)}
							<span className="flex-1" />
							<Button
								size="sm"
								variant="ghost"
								title="ChatGPT, Claude 같은 AI 에 붙여 넣고 원하는 효과를 적으면 이 창에 맞는 코드를 받을 수 있습니다."
								onClick={() => navigator.clipboard.writeText(AI_GUIDE).then(() => toast.success("복사했습니다. AI 대화창에 붙여 넣고 원하는 효과를 적으세요."), () => toast.error("복사하지 못했습니다."))}
							>
								AI에게 부탁할 글 복사
							</Button>
							<Button size="sm" variant="ghost" onClick={() => fileRef.current?.click()}>
								파일 열기
							</Button>
							<Button
								size="sm"
								variant="ghost"
								onClick={() => downloadBlob({ blob: new Blob([code], { type: "text/plain" }), filename: `${(parsed?.name ?? "효과").replace(/[<>:"/\\|?*]/g, "-")}.${parsed?.language === "js" ? "js" : "glsl"}` })}
							>
								파일로 저장
							</Button>
							<input
								ref={fileRef}
								type="file"
								accept=".glsl,.frag,.js,.txt"
								className="hidden"
								onChange={async (event) => {
									const file = event.target.files?.[0];
									event.target.value = "";
									if (file) change(await file.text());
								}}
							/>
						</div>
						<div className="flex min-h-0 flex-1 font-mono text-[13px] leading-5">
							<div ref={gutterRef} aria-hidden className="text-muted-foreground w-11 shrink-0 overflow-hidden py-3 pr-2 text-right select-none">
								{code.split("\n").map((_, index) => (
									// biome-ignore lint/suspicious/noArrayIndexKey: 줄 번호 자체가 열쇠입니다.
									<div key={index}>{index + 1}</div>
								))}
								<div className="h-8" />
							</div>
							<textarea
								aria-label="효과 코드"
								spellCheck={false}
								wrap="off"
								value={code}
								className="min-w-0 flex-1 resize-none bg-transparent py-3 pr-3 whitespace-pre outline-none"
								onChange={(event) => change(event.target.value)}
								onScroll={(event) => {
									if (gutterRef.current) gutterRef.current.scrollTop = event.currentTarget.scrollTop;
								}}
								onKeyDown={(event) => {
									if (event.key !== "Tab" || event.shiftKey) return;
									event.preventDefault();
									document.execCommand("insertText", false, "  ");
								}}
							/>
						</div>
					</div>
					<div className="flex w-[380px] shrink-0 flex-col overflow-y-auto">
						<div className="bg-black">
							{shown.parsed ? <CodeThumb code={shown.code} parsed={shown.parsed} params={params} playing onResult={setRunError} className="aspect-video w-full" /> : <div className="aspect-video w-full" />}
						</div>
						{error && (
							<pre role="alert" className="text-destructive bg-destructive/10 max-h-40 shrink-0 overflow-auto px-4 py-3 text-xs whitespace-pre-wrap">
								{error}
							</pre>
						)}
						<div className="flex flex-col gap-3.5 p-4">
							{parsed?.params.length === 0 && <p className="text-muted-foreground text-xs">설정값이 없습니다. uniform 이나 @param 을 적으면 여기에 조절 칸이 생깁니다.</p>}
							{parsed?.params.map((param) => (
								<PropertyParamField
									key={`${param.key}:${param.type}`}
									param={param}
									value={params[param.key] ?? param.default}
									onPreview={(value) => setParams((current) => ({ ...current, [param.key]: value }))}
									onCommit={() => {}}
								/>
							))}
						</div>
					</div>
				</div>
				<footer className="flex shrink-0 items-center gap-2 border-t px-5 py-3">
					{own && type && (
						<Button
							variant="destructive-foreground"
							onClick={() => {
								removeCode(type);
								closeEditor();
								toast.success("효과를 지웠습니다. 이미 쓴 곳에서는 효과 없이 보입니다.");
							}}
						>
							지우기
						</Button>
					)}
					<span className="flex-1" />
					{confirming && dirty && <span className="text-destructive text-xs">저장하지 않은 코드가 있습니다. 한 번 더 누르면 버립니다.</span>}
					<Button variant="outline" onClick={close}>
						닫기
					</Button>
					<Button disabled={Boolean(error) || (own && !dirty)} onClick={save}>
						{own ? "저장" : "내 효과로 저장"}
					</Button>
				</footer>
			</DialogContent>
		</Dialog>
	);
}
