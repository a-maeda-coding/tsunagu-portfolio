import Link from "next/link";

import { PageLayout } from "@/components/layout/PageLayout";
import { getButtonClassName } from "@/components/ui/Button";

export default function AboutPage() {
  return (
    <PageLayout>
      <div className="mx-auto w-full max-w-2xl">
        <section className="rounded-2xl border border-border bg-surface p-6 shadow-sm sm:p-8">
          <h1 className="text-2xl font-semibold text-foreground sm:text-3xl">
            人生会議（ACP）と、このアプリについて
          </h1>

          <div className="mt-8 space-y-8">
            <section>
              <h2 className="text-xl font-bold">人生会議（ACP）とは</h2>

              <div className="mt-3 space-y-3 leading-7 text-foreground">
                <p>
                  人生会議は、ご本人が大切にしたいことや、これからどのように過ごしたいかについて、
                  ご家族や身近な方と少しずつ話し合っていく取り組みです。
                </p>

                <p>
                  もしものときの医療やケアについて考えることも含まれますが、
                  一度にすべてを決める必要はありません。
                </p>

                <p>
                  気持ちが変わることもあるため、そのときの思いを何度でも話していくことが
                  大切にされています。
                </p>
              </div>
            </section>

            <section>
              <h2 className="text-xl font-bold">このアプリが支援すること</h2>

              <p className="mt-3 leading-7 text-foreground">
                AIがご本人の意思を決めるのではなく、
                あなたがご本人と話すためのきっかけづくりや、
                会話を振り返るお手伝いをします。
              </p>
            </section>

            <section>
              <h2 className="text-xl font-bold">このアプリでできること</h2>

              <ul className="mt-3 space-y-2 leading-7 text-foreground">
                <li>・話すきっかけを見つける</li>
                <li>・何気ない会話から生まれた「大切なことば」を残す</li>
                <li>・そのことばを、次の対話や必要なときにつなげる</li>
              </ul>
            </section>

            <section>
              <h2 className="text-xl font-bold">基本的な使い方</h2>

              <ol className="mt-3 list-decimal space-y-2 pl-6 leading-7 text-foreground">
                <li>話してみたいテーマを選ぶ</li>
                <li>AIの提案を参考に、ご本人と実際に話す</li>
                <li>会話を振り返り、「大切なことば」やあなたの気づきを残す</li>
                <li>記録を振り返り、次の対話につなげる</li>
              </ol>
            </section>

            <section className="rounded-xl bg-primary-light p-4">
              <h2 className="text-xl font-bold">大切なこと</h2>

              <ul className="mt-3 space-y-2 leading-7 text-foreground">
                <li>・ご本人に伝えたうえで、記録・利用してください。</li>
                <li>
                  ・このアプリは、医療判断や法的な意思表示・証明を行うものではありません。
                </li>
                <li>
                  ・過去の「大切なことば」は、今の気持ちと同じとは限りません。
                  必要に応じて、現在の気持ちを改めて確認してください。
                </li>
              </ul>
            </section>
          </div>

          <div className="mt-8">
            <Link
              href="/home"
              className={`${getButtonClassName("primary")} w-full sm:w-auto`}
            >
              ホームへ戻る
            </Link>
          </div>
        </section>
      </div>
    </PageLayout>
  );
}
