import { Button, ErrorState } from "@courseweb/ui";

const SyllabusPdfLoadError = ({
  title,
  retryLabel,
  onRetry,
}: {
  title: string;
  retryLabel: string;
  onRetry: () => void;
}) => (
  <ErrorState
    title={title}
    action={
      <Button variant="outline" size="sm" onClick={onRetry}>
        {retryLabel}
      </Button>
    }
  />
);

export default SyllabusPdfLoadError;
