import { createElement, type ComponentProps, type ReactElement } from "react";
import { pdf, Document } from "@react-pdf/renderer";

import { CollegeListPdfTemplate } from "@/features/pdf-exporter/components/CollegeListPdfTemplate";
import type { StudentProfile } from "@/features/counselor-input/types";
import type { RankedCollege } from "@/features/college-search/types";

type PdfDocumentElement = ReactElement<ComponentProps<typeof Document>>;

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

export async function generateCollegeListPdfBlob(
  profile: StudentProfile,
  colleges: RankedCollege[],
  counselorName?: string
): Promise<Blob> {
  const document = createElement(CollegeListPdfTemplate, {
    profile,
    colleges,
    counselorName,
  }) as PdfDocumentElement;
  return pdf(document).toBlob();
}

export function downloadPdfBlob(blob: Blob, studentName: string): void {
  const url = URL.createObjectURL(blob);
  const link = window.document.createElement("a");
  link.href = url;
  link.download = `${slugify(studentName || "college-list")}-college-list.pdf`;
  window.document.body.appendChild(link);
  link.click();
  window.document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
