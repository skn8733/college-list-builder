"use client";

import { useState } from "react";
import { Download, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { generateCollegeListPdfBlob, downloadPdfBlob } from "@/features/pdf-exporter/utils/pdf-generator";
import type { StudentProfile } from "@/features/counselor-input/types";
import type { RankedCollege } from "@/features/college-search/types";

interface PdfDownloadButtonProps {
  profile: StudentProfile;
  colleges: RankedCollege[];
  counselorName?: string;
}

export function PdfDownloadButton({ profile, colleges, counselorName }: PdfDownloadButtonProps) {
  const [isGenerating, setIsGenerating] = useState(false);

  async function handleDownload() {
    setIsGenerating(true);
    try {
      const blob = await generateCollegeListPdfBlob(profile, colleges, counselorName);
      downloadPdfBlob(blob, profile.studentName);
    } catch (error) {
      console.error("Failed to generate PDF report:", error);
    } finally {
      setIsGenerating(false);
    }
  }

  return (
    <Button variant="outline" onClick={handleDownload} disabled={isGenerating || colleges.length === 0}>
      {isGenerating ? <Loader2 className="animate-spin" /> : <Download />}
      Download PDF Report
    </Button>
  );
}
