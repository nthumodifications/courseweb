import { useState } from "react";
import { Viewer, Worker } from "@react-pdf-viewer/core";
import { ScrollArea } from "@radix-ui/react-scroll-area";

import "@react-pdf-viewer/core/lib/styles/index.css";
// Served from our own origin, built from the installed pdfjs-dist, so the
// worker always matches the library version and no third-party CDN can change
// the code that parses the PDF.
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.js?url";
import useDictionary from "@/dictionaries/useDictionary";
import { hardenPdfDocumentParams } from "./pdfDocumentParams";
import SyllabusPdfLoadError from "./SyllabusPdfLoadError";

const PDFViewer = ({ file }: { file: string }) => {
  const [attempt, setAttempt] = useState(0);
  const dict = useDictionary();

  return (
    <Worker workerUrl={pdfWorkerUrl}>
      <ScrollArea className="max-h-screen overflow-y-auto">
        <Viewer
          key={attempt}
          fileUrl={file}
          renderError={() => (
            <SyllabusPdfLoadError
              title={dict.course.details.pdf_load_failed}
              retryLabel={dict.common.try_again}
              onRetry={() => setAttempt((value) => value + 1)}
            />
          )}
          transformGetDocumentParams={hardenPdfDocumentParams}
        />
      </ScrollArea>
    </Worker>
  );
};

export default PDFViewer;
