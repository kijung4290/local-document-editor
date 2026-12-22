import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogBody,
	DialogContent,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

export function DeleteProjectDialog({
	isOpen,
	onOpenChange,
	onConfirm,
	projectNames,
}: {
	isOpen: boolean;
	onOpenChange: (open: boolean) => void;
	onConfirm: () => void;
	projectNames: string[];
}) {
	const count = projectNames.length;
	const isSingle = count === 1;
	const singleName = isSingle ? projectNames[0] : null;

	return (
		<Dialog open={isOpen} onOpenChange={onOpenChange}>
			<DialogContent
				onOpenAutoFocus={(event) => {
					event.preventDefault();
					event.stopPropagation();
				}}
			>
				<DialogHeader>
					<DialogTitle>
						{singleName ? (
							<>
								영상을 지울까요?{" "}
								<span className="inline-block max-w-[300px] truncate align-bottom">
									{singleName}
								</span>
															</>
						) : (
							`영상 ${count}개를 지울까요?`
						)}
					</DialogTitle>
				</DialogHeader>
				<DialogBody>
					<Alert variant="destructive">
						<AlertTitle>주의</AlertTitle>
						<AlertDescription>
							편집하던 내용과 여기에 불러온 파일 사본을 지웁니다. 되돌릴 수 없습니다. 컴퓨터에 있는 원본 파일은 그대로 남습니다.
						</AlertDescription>
					</Alert>
				</DialogBody>
				<DialogFooter>
					<Button variant="outline" onClick={() => onOpenChange(false)}>
						취소
					</Button>
					<Button variant="destructive" onClick={onConfirm}>
						영상 지우기
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
