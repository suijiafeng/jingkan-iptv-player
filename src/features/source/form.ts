import type { ImportPreview, SourceKind } from "../../domain/types";

export type SourceFormState = {
  kind: SourceKind;
  name: string;
  url: string;
  fileName: string;
  content: string;
  preview: ImportPreview | null;
};

export const initialForm = (kind: SourceKind = "url"): SourceFormState => ({
  kind,
  name: "",
  url: "",
  fileName: "",
  content: "",
  preview: null,
});
