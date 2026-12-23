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

// 탭이나 앱을 닫기 전에 앱이 부릅니다. 내보내는 중이거나 저장하지 못했으면 닫지 않고 물어보도록 알립니다.
// force는 내보내기를 멈추고 닫겠다는 뜻이라, 그때도 저장하지 못했으면 "unsaved"를 돌려줍니다.
async function finish(force = false): Promise<"exporting" | "unsaved" | "ok"> {
	const editor = EditorCore.getInstance();
	if (!editor.project.getActiveOrNull()) return "ok";
	if (editor.project.getExportState().isExporting) {
		if (!force) return "exporting";
		editor.project.cancelExport();
	}
	return (await editor.project.prepareExit()) ? "ok" : "unsaved";
}

Object.assign(window, { videoTab: { finish, core: EditorCore, codeStore: useCodeStore } });
