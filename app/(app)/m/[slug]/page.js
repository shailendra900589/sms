import Screen from "../../../../components/Screen";

export const dynamic = "force-dynamic";

export default async function ModulePage({ params }) {
  const { slug } = await params;
  return <Screen key={slug} slug={slug} />;
}
