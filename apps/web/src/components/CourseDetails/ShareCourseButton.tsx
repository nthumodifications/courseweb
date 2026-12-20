import { Share2 } from "lucide-react";
import { Button, toast } from "@courseweb/ui";
import useDictionary from "@/dictionaries/useDictionary";
import { trackEvent } from "@/lib/analytics";

type ShareCourseButtonProps = {
  displayName: string;
  link: string;
  iconOnly?: boolean;
};
const ShareCourseButton = ({
  displayName,
  link,
  iconOnly = false,
}: ShareCourseButtonProps) => {
  const dict = useDictionary();
  const handleShare = () => {
    if (navigator.share) {
      navigator
        .share({
          title: dict.dialogs.ShareCourseButton.share_prefix + displayName,
          text: dict.dialogs.ShareCourseButton.share_text_prefix + displayName,
          url: link,
        })
        .then(() => {
          trackEvent("share", {
            method: "web_share",
            content_type: "course",
            item_id: displayName,
          });
        })
        .catch((error) => console.log("Error sharing", error));
    } else {
      // copy to clipboard
      navigator.clipboard
        .writeText(window.location.href)
        .then(() => {
          trackEvent("share", {
            method: "copy_link",
            content_type: "course",
            item_id: displayName,
          });
          toast({
            title: dict.dialogs.ShareCourseButton.link_copied,
          });
        })
        .catch((error) => console.log("Error copying", error));
    }
  };

  return (
    <Button
      variant={iconOnly ? "ghost" : "outline"}
      size={iconOnly ? "icon" : "default"}
      className={iconOnly ? "bg-muted" : undefined}
      aria-label={iconOnly ? dict.dialogs.ShareCourseButton.button : undefined}
      onClick={handleShare}
    >
      <Share2 className={iconOnly ? "w-4 h-4" : "w-4 h-4 mr-2"} />
      {!iconOnly && dict.dialogs.ShareCourseButton.button}
    </Button>
  );
};

export default ShareCourseButton;
