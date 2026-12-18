#!/bin/zsh
# 欧跨 ERP（Amazon UK & DE）一键启动脚本
# 双击本文件即可启动本地服务并自动打开浏览器

set -e
setopt NO_BG_NICE

# 确保 Homebrew Node.js 在双击启动时的 PATH 中可用
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

PROJECT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$PROJECT_DIR"

clear
echo "=================================================="
echo "        欧跨 ERP（Amazon UK & DE）本地启动器"
echo "=================================================="
echo ""

# 检查 Node.js
if ! command -v npm >/dev/null 2>&1; then
  echo "❌ 未检测到 Node.js / npm，请确认已安装 Homebrew Node.js。"
  echo ""
  read "?按回车键退出..."
  exit 1
fi

# 如果 3000 端口已在运行，直接打开浏览器即可
if lsof -iTCP:3000 -sTCP:LISTEN -t >/dev/null 2>&1; then
  echo "✅ 检测到欧跨 ERP 已在 http://localhost:3000 运行中！"
  echo "🌐 正在为你打开浏览器..."
  open "http://localhost:3000"
  echo ""
  echo "如需重启服务，可先运行：lsof -ti :3000 | xargs kill -9"
  echo ""
  read "?按回车键关闭本提示窗口..."
  exit 0
fi

# 确保依赖已安装
if [ ! -d "$PROJECT_DIR/node_modules" ]; then
  echo "📦 首次运行正在安装依赖（npm install）..."
  npm install
fi

# 若 Prisma Schema 较本地 SQLite 库更新，自动无损同步表结构
if [ -f "$PROJECT_DIR/prisma/schema.prisma" ] && [ ! -f "$PROJECT_DIR/prisma/dev.db" -o "$PROJECT_DIR/prisma/schema.prisma" -nt "$PROJECT_DIR/prisma/dev.db" ]; then
  echo "🗄️ 检测到数据库结构更新，正在自动同步 SQLite..."
  npx prisma db push --skip-generate >/dev/null 2>&1 || npx prisma db push
fi

# 优先使用已构建的生产模式（更快更省内存），否则自动使用开发模式
START_CMD="dev"
MODE_LABEL="开发模式 (npm run dev)"
if [ -f "$PROJECT_DIR/.next/BUILD_ID" ]; then
  START_CMD="start"
  MODE_LABEL="极速生产模式 (npm run start)"
fi

echo "🚀 正在启动欧跨 ERP · $MODE_LABEL"
echo "📂 项目目录：$PROJECT_DIR"
echo "🌐 服务地址：http://localhost:3000"
echo "💡 提示：保持本窗口打开即可正常使用，按 Control + C 可安全停止。"
echo ""

# 后台等待 3000 端口就绪后自动打开默认浏览器
(
  for _ in {1..40}; do
    if curl -sf "http://localhost:3000" >/dev/null 2>&1; then
      open "http://localhost:3000"
      exit 0
    fi
    sleep 0.5
  done
) &

npm run "$START_CMD"
