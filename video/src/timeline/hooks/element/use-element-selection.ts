import { useCallback } from "react";
import { useEditor } from "@/editor/use-editor";
import { expandGroups } from "@/templates/group";
import type { ElementRef } from "@/timeline/types";

export function useElementSelection() {
	const editor = useEditor();
	const selectedElements = useEditor((e) => e.selection.getSelectedElements());

	// 고르자마자 이어서 끌 때도 맞도록, 그려진 때의 값이 아니라 지금 값을 읽습니다.
	const isElementSelected = useCallback(
		({ trackId, elementId }: ElementRef) =>
			editor.selection.getSelectedElements().some(
				(element) =>
					element.trackId === trackId && element.elementId === elementId,
			),
		[editor],
	);

	const selectElement = useCallback(
		({ trackId, elementId }: ElementRef) => {
			editor.selection.setSelectedElements({
				elements: expandGroups([{ trackId, elementId }]),
			});
		},
		[editor],
	);

	const addElementToSelection = useCallback(
		({ trackId, elementId }: ElementRef) => {
			if (isElementSelected({ trackId, elementId })) return;

			const selectedElements = editor.selection.getSelectedElements();
			editor.selection.setSelectedElements({
				elements: [
					...selectedElements,
					...expandGroups([{ trackId, elementId }]).filter(
						(ref) =>
							!selectedElements.some(
								(selected) => selected.elementId === ref.elementId,
							),
					),
				],
			});
		},
		[isElementSelected, editor],
	);

	const removeElementFromSelection = useCallback(
		({ trackId, elementId }: ElementRef) => {
			const removed = new Set(
				expandGroups([{ trackId, elementId }]).map((ref) => ref.elementId),
			);
			editor.selection.setSelectedElements({
				elements: editor.selection
					.getSelectedElements()
					.filter((element) => !removed.has(element.elementId)),
			});
		},
		[editor],
	);

	const toggleElementSelection = useCallback(
		({ trackId, elementId }: ElementRef) => {
			if (isElementSelected({ trackId, elementId })) {
				removeElementFromSelection({ trackId, elementId });
			} else {
				addElementToSelection({ trackId, elementId });
			}
		},
		[isElementSelected, addElementToSelection, removeElementFromSelection],
	);

	const clearElementSelection = useCallback(() => {
		editor.selection.clearSelection();
	}, [editor]);

	const setElementSelection = useCallback(
		({ elements }: { elements: ElementRef[] }) => {
			editor.selection.setSelectedElements({
				elements: expandGroups(elements),
			});
		},
		[editor],
	);


	/**
	 * Merges elements into the current selection, deduplicating by identity.
	 * Used for additive box-select where the pre-drag selection is preserved.
	 */
	const mergeElementsIntoSelection = useCallback(
		({ elements }: { elements: ElementRef[] }) => {
			const merged = [
				...editor.selection.getSelectedElements().filter(
					(selectedElement) =>
						!elements.some(
							(element) =>
								element.trackId === selectedElement.trackId &&
								element.elementId === selectedElement.elementId,
						),
				),
				...elements,
			];
			editor.selection.setSelectedElements({ elements: expandGroups(merged) });
		},
		[editor],
	);


	/**
	 * Handles click interaction on an element.
	 * - Regular click: select this element, together with its group
	 * - Multi-key click (Ctrl/Cmd): toggle this element in selection
	 */
	const handleElementClick = useCallback(
		({
			trackId,
			elementId,
			isMultiKey,
		}: ElementRef & { isMultiKey: boolean }) => {
			if (isMultiKey) {
				toggleElementSelection({ trackId, elementId });
			} else {
				selectElement({ trackId, elementId });
			}
		},
		[toggleElementSelection, selectElement],
	);

	return {
		selectedElements,
		isElementSelected,
		selectElement,
		setElementSelection,
		mergeElementsIntoSelection,
		addElementToSelection,
		removeElementFromSelection,
		toggleElementSelection,
		clearElementSelection,
		handleElementClick,
	};
}
