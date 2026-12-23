import { Button } from "@/components/ui/button";
import { HugeiconsIcon } from "@hugeicons/react";
import {
	ArrowLeft01Icon,
	ArrowRight01Icon,
	KeyframeIcon,
} from "@hugeicons/core-free-icons";
import { cn } from "@/utils/ui";

export function KeyframeToggle({
	isActive,
	isDisabled = false,
	title,
	onToggle,
	onPrevious,
	onNext,
}: {
	isActive: boolean;
	isDisabled?: boolean;
	title: string;
	onToggle: () => void;
	onPrevious?: (() => void) | null;
	onNext?: (() => void) | null;
}) {
	const step = (
		label: string,
		icon: typeof KeyframeIcon,
		onClick: (() => void) | null | undefined,
	) =>
		(onPrevious || onNext) && (
			<Button
				variant="text"
				aria-label={label}
				title={label}
				disabled={!onClick}
				onClick={onClick ?? undefined}
				className="[&>svg]:size-3 mb-0.5"
			>
				<HugeiconsIcon icon={icon} />
			</Button>
		);
	return (
		<>
		{step("앞 키프레임으로", ArrowLeft01Icon, onPrevious)}
		<Button
			variant="text"
			aria-pressed={isActive}
			disabled={isDisabled}
			title={title}
			onClick={onToggle}
			className="[&>svg]:size-3.5 mb-0.5"
		>
			<HugeiconsIcon
				icon={KeyframeIcon}
				className={cn(isActive && "text-primary fill-primary")}
			/>
		</Button>
		{step("다음 키프레임으로", ArrowRight01Icon, onNext)}
		</>
	);
}
