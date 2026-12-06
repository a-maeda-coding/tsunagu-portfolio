import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: {
    root: __dirname,
  },
  // 開発中に画面の左下へ出る「N」のインジケーターを消す
  // （デモ撮影・スクリーンショットに写り込むため）
  devIndicators: false,
  // Next.jsによるAIエージェント向けファイルの自動生成を無効化する
  agentRules: false,
  experimental: {
    agentUpgrade: false,
  },
};

export default nextConfig;
