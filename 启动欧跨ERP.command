#!/bin/zsh
# 欧跨 ERP（Amazon UK & DE）一键启动脚本
# 双击本文件即可自动拉起本地 8001/8002 开源采集服务 + 启动主系统并自动打开浏览器

set -e
setopt NO_BG_NICE
setopt NULL_GLOB

# 确保 Homebrew Node.js / Python / Conda 在双击启动时的 PATH 中可用
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/miniconda3/bin:$HOME/anaconda3/bin:$PATH"

PROJECT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$PROJECT_DIR"

LOG_DIR="$PROJECT_DIR/.logs"
mkdir -p "$LOG_DIR"

typeset -a STARTED_PIDS
STARTED_PIDS=()

cleanup() {
  if (( ${#STARTED_PIDS[@]} > 0 )); then
    echo ""
    echo "🧹 正在停止本次拉起的本地采集子进程..."
    for pid in "${STARTED_PIDS[@]}"; do
      if kill -0 "$pid" >/dev/null 2>&1; then
        kill "$pid" >/dev/null 2>&1 || true
      fi
    done
  fi
}
trap cleanup EXIT INT TERM

# 安全读取 .env / .env.local 中的本地采集目录配置（不破坏原环境）
load_env_var() {
  local key="$1"
  local val=""
  for env_file in "$PROJECT_DIR/.env" "$PROJECT_DIR/.env.local"; do
    if [[ -f "$env_file" ]]; then
      local line
      line="$(grep -E "^[[:space:]]*${key}=" "$env_file" | tail -n 1 || true)"
      if [[ -n "$line" ]]; then
        val="${line#*=}"
        val="${val%\"}"
        val="${val#\"}"
        val="${val%\'}"
        val="${val#\'}"
        val="${val/#\~/$HOME}"
      fi
    fi
  done
  echo "$val"
}

is_port_listening() {
  local port="$1"
  lsof -iTCP:"$port" -sTCP:LISTEN -t >/dev/null 2>&1
}

find_scraper_dir() {
  local configured="$1"
  shift
  local candidates=("$@")

  if [[ -n "$configured" && -d "$configured" ]]; then
    echo "$configured"
    return 0
  fi

  local base_dirs=(
    "$PROJECT_DIR/scrapers"
    "$PROJECT_DIR"
    "$(dirname "$PROJECT_DIR")"
    "$HOME"
    "$HOME/Desktop"
  )

  for base in "${base_dirs[@]}"; do
    [[ -d "$base" ]] || continue
    for name in "${candidates[@]}"; do
      if [[ -d "$base/$name" ]]; then
        echo "$base/$name"
        return 0
      fi
    done
  done
  return 1
}

detect_python_bin() {
  local dir="$1"
  local py_candidates=(
    "$dir/.venv/bin/python"
    "$dir/venv/bin/python"
    "$dir/env/bin/python"
    "$dir/.conda/bin/python"
  )
  for py in "${py_candidates[@]}"; do
    if [[ -x "$py" ]]; then
      echo "$py"
      return 0
    fi
  done
  if command -v python3 >/dev/null 2>&1; then
    command -v python3
    return 0
  fi
  if command -v python >/dev/null 2>&1; then
    command -v python
    return 0
  fi
  return 1
}

# 后台拉起单个本地采集服务（失败或未找到目录时温和降级，绝不阻塞主应用）
ensure_scraper_service() {
  local label="$1"
  local port="$2"
  local env_key="$3"
  shift 3
  local folder_names=("$@")

  local log_file="$LOG_DIR/scraper-${port}.log"

  if is_port_listening "$port"; then
    echo "   ✅ [$port] $label 已在运行（跳过重复启动）"
    return 0
  fi

  local configured_dir
  configured_dir="$(load_env_var "$env_key")"
  local target_dir=""
  target_dir="$(find_scraper_dir "$configured_dir" "${folder_names[@]}" || true)"

  if [[ -z "$target_dir" ]]; then
    echo "   ⚪ [$port] 未检测到 $label 目录（可在 .env 中配置 $env_key）"
    return 1
  fi

  local py_bin=""
  py_bin="$(detect_python_bin "$target_dir" || true)"

  echo "   🔄 [$port] 正在后台拉起 $label（目录：$target_dir）..."
  : > "$log_file"

  if [[ -f "$target_dir/server.mjs" ]] && command -v node >/dev/null 2>&1; then
    (cd "$target_dir" && PORT="$port" node server.mjs >> "$log_file" 2>&1) &
    STARTED_PIDS+=($!)
    return 0
  elif [[ -x "$target_dir/start.sh" ]]; then
    (cd "$target_dir" && PORT="$port" ./start.sh >> "$log_file" 2>&1) &
    STARTED_PIDS+=($!)
    return 0
  elif [[ -x "$target_dir/run.sh" ]]; then
    (cd "$target_dir" && PORT="$port" ./run.sh >> "$log_file" 2>&1) &
    STARTED_PIDS+=($!)
    return 0
  elif [[ -n "$py_bin" ]]; then
    local uvicorn_bin="${py_bin%/python}/uvicorn"
    if [[ ! -x "$uvicorn_bin" ]]; then
      uvicorn_bin="$(command -v uvicorn 2>/dev/null || true)"
    fi

    if [[ -n "$uvicorn_bin" && -f "$target_dir/main.py" ]] && grep -qE "FastAPI|app\s*=" "$target_dir/main.py" 2>/dev/null; then
      (cd "$target_dir" && PORT="$port" "$uvicorn_bin" main:app --host 127.0.0.1 --port "$port" >> "$log_file" 2>&1) &
      STARTED_PIDS+=($!)
      return 0
    elif [[ -n "$uvicorn_bin" && -f "$target_dir/app.py" ]] && grep -qE "FastAPI|app\s*=" "$target_dir/app.py" 2>/dev/null; then
      (cd "$target_dir" && PORT="$port" "$uvicorn_bin" app:app --host 127.0.0.1 --port "$port" >> "$log_file" 2>&1) &
      STARTED_PIDS+=($!)
      return 0
    elif [[ -f "$target_dir/run.py" ]]; then
      (cd "$target_dir" && PORT="$port" "$py_bin" run.py >> "$log_file" 2>&1) &
      STARTED_PIDS+=($!)
      return 0
    elif [[ -f "$target_dir/main.py" ]]; then
      (cd "$target_dir" && PORT="$port" "$py_bin" main.py >> "$log_file" 2>&1) &
      STARTED_PIDS+=($!)
      return 0
    elif [[ -f "$target_dir/app.py" ]]; then
      (cd "$target_dir" && PORT="$port" "$py_bin" app.py >> "$log_file" 2>&1) &
      STARTED_PIDS+=($!)
      return 0
    elif [[ -f "$target_dir/server.py" ]]; then
      (cd "$target_dir" && PORT="$port" "$py_bin" server.py >> "$log_file" 2>&1) &
      STARTED_PIDS+=($!)
      return 0
    fi
  fi

  if [[ -f "$target_dir/package.json" ]] && command -v npm >/dev/null 2>&1; then
    (cd "$target_dir" && PORT="$port" npm start >> "$log_file" 2>&1) &
    STARTED_PIDS+=($!)
    return 0
  fi

  echo "   ⚠️  [$port] 已定位目录 $target_dir，但未识别到可执行启动入口（支持 start.sh / main.py / app.py / run.py / server.py）"
  return 1
}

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

# 1. 自动检测并后台拉起本地开源采集服务（8001 Amazon / 8002 Google / 可选 8003 TikTok）
echo "📡 检查本地开源采集服务状态..."
typeset -a WAIT_PORTS
WAIT_PORTS=()

if ! is_port_listening 8001; then
  if ensure_scraper_service "Amazon 开源采集服务" 8001 "LOCAL_AMAZON_SCRAPER_DIR" \
    "amazon-scraper" "omkarcloud-amazon-scraper" "amazon_scraper" "scraper-8001"; then
    WAIT_PORTS+=(8001)
  fi
else
  echo "   ✅ [8001] Amazon 开源采集服务 已在运行"
fi

if ! is_port_listening 8002; then
  if ensure_scraper_service "Google 趋势/购物采集服务" 8002 "LOCAL_GOOGLE_SCRAPER_DIR" \
    "google-scraper" "omkarcloud-google-scraper" "google_scraper" "scraper-8002"; then
    WAIT_PORTS+=(8002)
  fi
else
  echo "   ✅ [8002] Google 趋势/购物采集服务 已在运行"
fi

if ! is_port_listening 8003; then
  if ensure_scraper_service "TikTok 本地解析服务（可选）" 8003 "LOCAL_TIKTOK_SCRAPER_DIR" \
    "douyin_tiktok_download_api" "tiktok-scraper" "tiktok_scraper" "scraper-8003"; then
    WAIT_PORTS+=(8003)
  fi
else
  echo "   ✅ [8003] TikTok 本地解析服务 已在运行"
fi

# 最长等待 8 秒确认新拉起的采集端口就绪（绝不阻塞主服务启动）
if (( ${#WAIT_PORTS[@]} > 0 )); then
  echo "⏳ 等待本地采集端口就绪（最多 8 秒）..."
  for _ in {1..20}; do
    all_ready=1
    for p in "${WAIT_PORTS[@]}"; do
      if ! is_port_listening "$p"; then
        all_ready=0
        break
      fi
    done
    if (( all_ready == 1 )); then
      break
    fi
    sleep 0.4
  done
fi

echo ""
echo "📊 端口在线状态汇总："
for p_info in "8001:Amazon 开源采集" "8002:Google 趋势/购物" "8003:TikTok 本地解析(可选)"; do
  p_num="${p_info%%:*}"
  p_name="${p_info#*:}"
  if is_port_listening "$p_num"; then
    echo "   🟢 :$p_num  $p_name — 在线就绪"
  else
    echo "   ⚪ :$p_num  $p_name — 未启动（日志：.logs/scraper-${p_num}.log）"
  fi
done
echo ""

# 如果 3000 端口已在运行，直接打开浏览器即可
if is_port_listening 3000; then
  echo "✅ 检测到欧跨 ERP 主服务已在 http://localhost:3000 运行中！"
  echo "🌐 正在为你打开浏览器..."
  open "http://localhost:3000"
  echo ""
  echo "如需重启主服务，可先运行：lsof -ti :3000 | xargs kill -9"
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

# 优先使用已构建的生产模式（更快更省内存）；若检测到 src/ 代码有更新则自动增量重新构建，否则自动降级开发模式
START_CMD="dev"
MODE_LABEL="开发模式 (npm run dev)"
if [ -f "$PROJECT_DIR/.next/BUILD_ID" ]; then
  if [ -n "$(find "$PROJECT_DIR/src" -type f -newer "$PROJECT_DIR/.next/BUILD_ID" -print -quit 2>/dev/null)" ]; then
    echo "🔨 检测到前端/后端源码已更新，正在自动同步生产构建（npm run build）..."
    if npm run build; then
      START_CMD="start"
      MODE_LABEL="极速生产模式 (npm run start)"
    fi
  else
    START_CMD="start"
    MODE_LABEL="极速生产模式 (npm run start)"
  fi
fi

echo "🚀 正在启动欧跨 ERP · $MODE_LABEL"
echo "📂 项目目录：$PROJECT_DIR"
echo "🌐 服务地址：http://localhost:3000"
echo "💡 提示：保持本窗口打开即可正常使用，按 Control + C 可安全停止主服务及本次拉起的采集服务。"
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
