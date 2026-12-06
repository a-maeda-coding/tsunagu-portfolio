import Link from "next/link";

import { Illustration } from "@/components/brand/Illustration";
import { IconBadge } from "@/components/brand/IconBadge";
import { PageLayout } from "@/components/layout/PageLayout";
import { getButtonClassName } from "@/components/ui/Button";

export default function Home() {
  return (
    <PageLayout className="justify-center py-2! sm:py-6!">
      <div className="mx-auto w-full max-w-2xl">
        {/* 会話のイラスト(飾り)。スマホでも、ボタンまで1画面に収まる大きさにする */}
        <div className="flex justify-center">
          <Illustration className="h-auto w-20 sm:w-40" />
        </div>

        {/* 日本語を、言葉のまとまりで折り返す(「大切なことば」が途中で切れないように) */}
        <section className="rounded-2xl border border-border bg-surface p-4 shadow-sm [word-break:auto-phrase] sm:p-8">
          <p className="text-sm font-medium text-accent">人生会議（ACP）</p>

          <h1 className="mt-2 text-xl leading-snug text-foreground sm:mt-3 sm:text-3xl sm:leading-relaxed">
            ご本人とこれからのことを話したい、
            <br className="hidden sm:block" />
            ご家族や身近な方へ。
          </h1>

          <p className="mt-3 leading-6 text-foreground sm:mt-4 sm:leading-7">
            このアプリは、
            <br />
            <strong>
              AIを活用して、ご本人との対話を一歩後ろから支えます。
            </strong>
          </p>

          <div className="mt-4 sm:mt-6">
            <h2 className="text-xl font-bold">
              このアプリで大切にしていること
            </h2>

            <ul className="mt-2 space-y-1 leading-6 text-foreground sm:mt-3 sm:space-y-2 sm:leading-7">
              <li className="flex items-start gap-3">
                <IconBadge icon="talk" tone="coral" />
                <span>話すきっかけを見つける</span>
              </li>
              <li className="flex items-start gap-3">
                <IconBadge icon="note" tone="mustard" />
                <span>何気ない会話から生まれた「大切なことば」を残す</span>
              </li>
              <li className="flex items-start gap-3">
                <IconBadge icon="link" tone="sage" />
                <span>そのことばを、次の対話や必要なときにつなげる</span>
              </li>
            </ul>
          </div>

          <div className="mt-4 rounded-xl bg-primary-light p-3 sm:mt-6 sm:p-4">
            <h2 className="text-foreground">ご利用にあたって</h2>

            <p className="mt-1 leading-6 text-foreground sm:mt-2 sm:leading-7">
              このアプリは、
              <br />
              医療判断や法的な意思表示・証明を行うものではありません。
            </p>

            <p className="mt-2 leading-6 text-foreground sm:mt-3 sm:leading-7">
              ご本人に伝えたうえで、記録・利用してください。
            </p>
          </div>

          <div className="mt-4 flex flex-col gap-2 sm:mt-6 sm:flex-row sm:gap-3">
            <Link
              href="/signup"
              className={`${getButtonClassName("primary")} flex-1`}
            >
              はじめる
            </Link>

            <Link
              href="/login"
              className={`${getButtonClassName("secondary")} flex-1`}
            >
              ログイン
            </Link>
          </div>
        </section>
      </div>
    </PageLayout>
  );
}
