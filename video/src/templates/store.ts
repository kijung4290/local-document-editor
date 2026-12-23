import { createSavedList, fromFile, toFile } from "@/presets/saved-list";
import type { CreateTimelineElement } from "@/timeline";
import { builtInTemplates } from "./builtin";
import { isTemplate, type Template } from "./template";

/** 조각이 쓰는 효과와 전환의 종류 */
const usedTypes = (element: CreateTimelineElement): string[] =>
	element.type === "audio" ? [] : [element.type === "effect" ? element.effectType : "", ...(element.effects ?? []).map((effect) => effect.type), element.transitionIn?.type ?? "", element.transitionOut?.type ?? ""];

const list = createSavedList<Template>("video-templates", isTemplate);
export const useMyTemplates = list.useList;
export const addMyTemplate = list.add;
export const removeMyTemplate = list.remove;
export const templateFile = (template: Template) => toFile("video-template", template, template.items.flatMap(({ element }) => usedTypes(element)));
export const readTemplateFile = (text: string) => fromFile("video-template", text, isTemplate);
export const findTemplate = (id: string): Template | undefined => [...builtInTemplates(), ...useMyTemplates.getState().items].find((template) => template.id === id);
