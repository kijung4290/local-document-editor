import { EditorCore } from "@/core";
import { createRoot } from "react-dom/client";
import { ThemeProvider } from "next-themes";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";
import Editor from "@/app/editor/[project_id]/page";
import Projects from "@/app/projects/page";
import { usePath } from "@/shims/navigation";
import { useCodeStore } from "@/code-effects/store";
import { registerFonts } from "@/text/fonts";

function App() { return usePath().startsWith("/editor/") ? <Editor /> : <Projects />; }
registerFonts();
// 디스크가 모자랄 때 편집하던 영상이 저절로 지워지지 않게 합니다.
void navigator.storage?.persist?.();
createRoot(document.getElementById("root")!).render(<ThemeProvider attribute="class" defaultTheme="system"><TooltipProvider><App /><Toaster /></TooltipProvider></ThemeProvider>);

// 탭이나 앱을 닫기 전에 앱이 부릅니다. 내보내는 중이면 닫지 않고 물어보도록 알립니다.
async function finish(force = false): Promise<"exporting" | "ok"> {
	const editor = EditorCore.getInstance();
	if (!editor.project.getActiveOrNull()) return "ok";
	if (editor.project.getExportState().isExporting) {
		if (!force) return "exporting";
		editor.project.cancelExport();
	}
	await editor.project.prepareExit();
	for (let tries = 0; editor.save.getIsDirty() && tries < 50; tries++) {
		await editor.save.flush();
		await new Promise((resolve) => setTimeout(resolve, 60));
	}
	return "ok";
}

Object.assign(window, { videoTab: { finish, core: EditorCore, codeStore: useCodeStore } });
