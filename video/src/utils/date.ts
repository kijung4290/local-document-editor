export function formatDate({ date }: { date: Date }): string {
	return date.toLocaleDateString("ko-KR", {
		month: "long",
		day: "numeric",
		year: "numeric",
	});
}
