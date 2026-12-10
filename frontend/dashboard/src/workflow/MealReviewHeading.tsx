const dateFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC',
});

type Props = { screen: 'scoring' | 'follow-up'; patientId: string; baselineAt?: string };

export default function MealReviewHeading({ screen, patientId, baselineAt }: Props) {
  const scoring = screen === 'scoring';
  const timestamp = Date.parse(baselineAt || '');
  return <header className="meal-review-heading">
    <h2 id={scoring ? 'meal-score-title' : 'workflow-title'}>{scoring ? 'Score and factors' : 'Follow-up'}</h2>
    <p>{patientId}{Number.isFinite(timestamp) && <> · Meal <time dateTime={baselineAt}>{dateFormat.format(timestamp)} UTC</time></>}</p>
    <a href={scoring ? '#workflow-section' : '#score-step'}>{scoring ? 'View follow-up' : 'View current score'}</a>
  </header>;
}
