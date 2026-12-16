import { useParams } from "react-router-dom";
import { contentLanguage } from "@/helpers/contentLanguage";
import CityBusesPreview from "../Changelog/previews/CityBusesPreview";

export default function Bus() {
  const { lang } = useParams();
  return (
    <div className="rounded-xl border bg-card [&_h3]:text-xs [&_div.py-4]:py-2">
      <CityBusesPreview language={contentLanguage(lang)} />
    </div>
  );
}
