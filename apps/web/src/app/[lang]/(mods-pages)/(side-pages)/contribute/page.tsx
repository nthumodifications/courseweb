import type { ReactNode } from "react";
import { Button } from "@courseweb/ui";
import IssueFormDialog from "@/components/Forms/IssueFormDialog";
import Footer from "@/components/Footer";
import useDictionary from "@/dictionaries/useDictionary";
import CourseStatisticsContribution from "./CourseStatisticsContribution";

const ContributionSection = ({
  copy,
  action,
  children,
}: {
  copy: { title: string; description: string };
  action: ReactNode;
  children?: ReactNode;
}) => (
  <section className="rounded-xl bg-muted/70 px-1 pb-1">
    <h2 className="px-3 py-2 text-base font-bold">{copy.title}</h2>
    <div className="flex flex-col gap-4 rounded-lg bg-background p-4 md:flex-row md:items-center md:justify-between">
      <div className="flex flex-col gap-2">
        <p className="leading-relaxed">{copy.description}</p>
        {children && (
          <div className="flex flex-wrap gap-4 text-sm text-muted-foreground [&_a]:underline [&_a]:underline-offset-4 [&_a:hover]:text-foreground">
            {children}
          </div>
        )}
      </div>
      <div className="grid shrink-0 md:w-44">{action}</div>
    </div>
  </section>
);

const ContributePage = () => {
  const { contribute: copy } = useDictionary();

  return (
    <div className="flex flex-col gap-6 px-4">
      <article className="flex flex-col gap-6">
        <header className="flex flex-col gap-1">
          <h1 className="text-xl font-bold">{copy.title}</h1>
          <p className="text-muted-foreground">{copy.subtitle}</p>
        </header>

        <ContributionSection
          copy={copy.course_statistics}
          action={<CourseStatisticsContribution />}
        />

        <ContributionSection
          copy={copy.feedback}
          action={
            <IssueFormDialog>
              <Button>{copy.feedback.form}</Button>
            </IssueFormDialog>
          }
        >
          <a href="https://github.com/nthumodifications/courseweb/issues/new?assignees=&labels=&projects=&template=bug_report.md&title=">
            {copy.feedback.bug}
          </a>
          <a href="https://github.com/nthumodifications/courseweb/issues/new?assignees=&labels=&projects=&template=feature_request.md&title=">
            {copy.feedback.feature}
          </a>
        </ContributionSection>

        <ContributionSection
          copy={copy.development}
          action={
            <Button asChild>
              <a href="https://github.com/nthumodifications/courseweb">
                {copy.development.repository}
              </a>
            </Button>
          }
        >
          <a href="https://github.com/nthumodifications/courseweb/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22">
            {copy.development.first_issues}
          </a>
        </ContributionSection>

        <ContributionSection
          copy={copy.support}
          action={
            <Button asChild>
              <a href="https://opencollective.com/nthumods">
                {copy.support.donate}
              </a>
            </Button>
          }
        >
          <a href="mailto:nthumods@gmail.com">{copy.support.email}</a>
          <a href="https://instagram.com/nthumods">{copy.support.instagram}</a>
        </ContributionSection>
        <section className="rounded-xl bg-muted/70 px-1 pb-1">
          <h2 className="px-3 py-2 text-base font-bold">
            {copy.sponsors.title}
          </h2>
          <div className="flex flex-col gap-3 rounded-lg bg-background p-4">
            <p className="leading-relaxed">{copy.sponsors.description}</p>
            <div className="flex items-center gap-3">
              <img
                src="/images/cerana_dc.png"
                alt={copy.sponsors.cerana_name}
                width={48}
                height={48}
                className="shrink-0 rounded-lg"
              />
              <div className="flex flex-col">
                <span className="font-bold">{copy.sponsors.cerana_name}</span>
                <span className="text-sm text-muted-foreground">
                  {copy.sponsors.cerana}
                </span>
              </div>
            </div>
          </div>
        </section>
      </article>
      <Footer />
    </div>
  );
};

export default ContributePage;
