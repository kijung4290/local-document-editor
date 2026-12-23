import { useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { CloudUploadIcon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { PanelView } from "@/components/editor/panels/assets/views/base-panel";
import { useEditor } from "@/editor/use-editor";
import { insertCaptionChunksAsTextTrack } from "@/subtitles/insert";
import { decodeSubtitleFile, parseSubtitleFile } from "@/subtitles/parse";
import { ensureFonts } from "@/text/fonts";

export function Captions() {
	const editor = useEditor();
	const inputRef = useRef<HTMLInputElement>(null);
	const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);

	const importFile = async (file: File) => {
		try {
			const input = decodeSubtitleFile({ bytes: new Uint8Array(await file.arrayBuffer()) });
			const result = parseSubtitleFile({ fileName: file.name, input });
			// 줄을 나눌 때 글자 너비를 재므로 글꼴부터 읽습니다.
			await ensureFonts([...new Set(result.captions.map((caption) => caption.style?.fontFamily ?? "Pretendard"))]);
			if (!result.captions.length || insertCaptionChunksAsTextTrack({ editor, captions: result.captions }) === null) {
				setMessage({ error: true, text: "파일에서 자막을 찾지 못했습니다." });
				return;
			}
			const skipped = result.skippedCueCount ? ` 형식이 잘못된 ${result.skippedCueCount}개는 건너뛰었습니다.` : "";
			setMessage({ error: false, text: `자막 ${result.captions.length}개를 넣었습니다.${skipped}` });
		} catch (error) {
			setMessage({ error: true, text: error instanceof Error ? error.message : String(error) });
		}
	};

	return (
		<PanelView title="자막">
			<input
				ref={inputRef}
				type="file"
				accept=".srt,.ass"
				className="hidden"
				onChange={(event) => {
					const file = event.target.files?.[0];
					event.target.value = "";
					if (file) void importFile(file);
				}}
			/>
			<div className="flex flex-col gap-3">
				<p className="text-muted-foreground text-sm">SRT 또는 ASS 자막 파일을 불러오면 시간에 맞춰 글자 트랙으로 들어갑니다.</p>
				<Button type="button" variant="outline" onClick={() => inputRef.current?.click()}>
					<HugeiconsIcon icon={CloudUploadIcon} />
					자막 파일 불러오기
				</Button>
				{message && <p className={message.error ? "text-destructive text-sm" : "text-sm"}>{message.text}</p>}
			</div>
		</PanelView>
	);
}
