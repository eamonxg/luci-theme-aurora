# GitHub 仓库迁移指南（Repository Migration Runbook）

本文档记录将 `eamonxg/openwrt-aurora` 单仓（Monorepo）平滑迁移至另一个 GitHub 仓库（下文以 `<NEW_OWNER>/<NEW_REPO>` 代指，例如迁入独立 GitHub Organization 或更换仓库名）时，**所有需要在 GitHub 仓库侧配置的项目、仓内硬编码引用替换清单，以及 Cloudflare 联动注意事项**。

---

## 0. 迁移方式选型

| 对比维度 | 方式 A：GitHub 官方 Transfer / Rename（推荐） | 方式 B：新建目标仓库并推送（Clean Repo） |
| :--- | :--- | :--- |
| 操作入口 | 旧仓 *Settings → General → Danger Zone → Transfer / Rename* | 新建空仓 `<NEW_OWNER>/<NEW_REPO>` 后 `git push` |
| Issues / PRs / Stars | **自动完整保留**（编号不变） | 不保留历史 Issues / PRs / Stars |
| GitHub Releases 附件 | **自动完整保留**（`.apk` / `.ipk` / `SHA256SUMS`） | 仅 `git push --tags` 不会搬运附件，需执行第 3 节脚本同步或重跑构建 |
| 旧地址重定向 | GitHub 自动维护 Git `clone` / `src-git` 与 Web `301` 重定向（只要旧名不被重新占用） | 无重定向，存量 `src-git` 用户必须手动改 URL |
| Secrets / Environments | 同账号改名保留；跨账号/迁入 Org 后需复核 `production` 环境 Secrets 与分支保护规则 | 需按第 1 节全量配置 |

> [!IMPORTANT]
> 无论采用方式 A 还是方式 B，**第 1 节（GitHub 仓库侧核对）**与**第 2 节（仓内 `eamonxg/openwrt-aurora` 硬编码地址更新）**都必须执行，否则 `deploy-feed.yml` 会继续从旧仓拉包、`contributors.yml` 会因仓库名守卫跳过执行。

---

## 1. GitHub 仓库自带配置迁移清单（Repo-Side Settings）

先在终端设定目标仓库变量，后续命令可直接复制执行：

```bash
export OLD_REPO="eamonxg/openwrt-aurora"
export NEW_REPO="<NEW_OWNER>/<NEW_REPO>"
```

### 1.1 基础元数据与线性历史合并策略（对齐 `AGENTS.md`）

本仓强制要求 **100% 线性历史（禁止 Merge Commit）**，仅允许 **Squash Merge** 与 **Rebase Merge**，并在合并后自动清理特性分支：

```bash
# 1) 更新仓库简介、主页与线性历史合并策略
gh api -X PATCH "repos/$NEW_REPO" \
  -f description="OpenWrt applications and themes under the Aurora brand" \
  -f homepage="https://openwrt.eamonxg.fun" \
  -f default_branch="main" \
  -F has_issues=true \
  -F has_wiki=false \
  -F has_projects=false \
  -F allow_squash_merge=true \
  -F allow_rebase_merge=true \
  -F allow_merge_commit=false \
  -F delete_branch_on_merge=true \
  -f squash_merge_commit_title="COMMIT_OR_PR_TITLE" \
  -f squash_merge_commit_message="COMMIT_MESSAGES"

# 2) 同步仓库 Topics 标签
gh api -X PUT "repos/$NEW_REPO/topics" \
  --input - <<'EOF'
{
  "names": ["aurora", "openwrt", "luci", "luci-theme", "shadcn-ui", "immortalwrt", "router"]
}
EOF
```

### 1.2 Issue / PR 标签体系一键同步

所有标签定义已声明式收敛至仓内 [`.github/labels.json`](../.github/labels.json)，直接运行同步脚本即可在任意新仓一键创建/更新全部 **21 个标签**，并清理无用的 GitHub 默认标签（`accessibility`、`help wanted`、`question`）：

```bash
# 先预览变更（不修改远端）
bash .github/scripts/sync-labels.sh "$NEW_REPO" --prune-obsolete --dry-run

# 确认无误后正式同步（若需严格删除所有不在清单中的标签，改用 --prune-all）
bash .github/scripts/sync-labels.sh "$NEW_REPO" --prune-obsolete
```

重构后的单仓标签分层如下（由 [`.github/workflows/labeler.yml`](../.github/workflows/labeler.yml) 根据 Issue 表单下拉项与 PR 改动路径**零配置自动打标**，无需额外 Secret）：

| 维度 | 标签列表 | 自动触发机制 |
| :--- | :--- | :--- |
| **类型标签** | `bug`、`enhancement`、`compatibility`、`performance`、`documentation`、`dependencies`、`security` | Issue 模板自动挂载 `bug` / `compatibility` / `enhancement`；纯文档 PR 自动挂 `documentation`；Renovate/Dependabot PR 自动挂 `dependencies` |
| **单仓包与模块范围** | `pkg: aurora`、`pkg: shadcn`、`pkg: config`、`area: devkit`、`area: feed`、`area: hub`、`area: ci` | Issue 依据表单 `Affected Component` 字段自动识别；PR 依据改动目录（`themes/*`、`applications/*`、`packages/*`、`cloud/*`、`.github/*`）自动识别 |
| **分诊与协作状态** | `needs info`、`needs reproduction`、`good first issue`、`pr welcome`、`duplicate`、`invalid`、`wontfix` | 维护者分诊时按需标记 |

### 1.3 GitHub Actions 权限与 `main` 分支保护（Ruleset）

1. **Actions Workflow 默认权限**（*Settings → Actions → General*）：
   - **Actions permissions**：选择 `Allow all actions and reusable workflows`（CI 与发布依赖 `actions/*`、`pnpm/action-setup`、`browser-actions/setup-chrome`、`softprops/action-gh-release`、`cloudflare/wrangler-action`）。
   - **Workflow permissions**：保持最小权限 **`Read repository contents and packages permissions`**（需要写权限的 `release-package.yml`、`contributors.yml`、`labeler.yml` 均已在 YAML 顶层显式声明 `permissions:`）：

   ```bash
   gh api -X PUT "repos/$NEW_REPO/actions/permissions/workflow" \
     -f default_workflow_permissions="read" \
     -F can_approve_pull_request_reviews=false
   ```

2. **`main` 分支保护建议**（*Settings → Rules → Rulesets → New branch ruleset*）：
   - Target branch：`Default branch (main)`
   - 勾选 **Restrict deletions**、**Block force pushes**、**Require linear history**
   - 勾选 **Require status checks to pass**：添加 `verify` 与 `Feed real-tool verification (usign + apk)`（来自 `CI` 工作流）

### 1.4 `production` Environment、Variables 与 Secrets（关键部署凭据）

[`deploy-feed.yml`](../.github/workflows/deploy-feed.yml)、[`deploy-hub.yml`](../.github/workflows/deploy-hub.yml)、[`rollback-feed.yml`](../.github/workflows/rollback-feed.yml) 与 [`rollback-hub.yml`](../.github/workflows/rollback-hub.yml) 均绑定在 `environment: production` 下运行。

#### 第一步：创建 `production` 环境并限制仅 `main` 分支与 `luci-*-v*` 发版标签可部署

在 GitHub 网页端 *Settings → Environments → New environment* 创建 **`production`**，并将 **Deployment branches and tags** 设为 **Selected branches and tags**，同时添加 **`main` 分支**与 **`luci-*-v*` 标签**（`release-package.yml` 监听 `push: tags: ["luci-*-v*"]` 并在 `production` 环境内给 `.apk` 与 `SHA256SUMS.sig` 签名；防止任意非受控分支接触生产私钥与 Cloudflare API Token）：

```bash
# 通过 API 创建 production 环境并开启自定义策略，随后放行 main 分支与 luci-*-v* 标签
gh api -X PUT "repos/$NEW_REPO/environments/production" \
  --input - <<'EOF'
{
  "deployment_branch_policy": {
    "protected_branches": false,
    "custom_branch_policies": true
  }
}
EOF

gh api -X POST "repos/$NEW_REPO/environments/production/deployment-branch-policies" \
  -f name="main" -f type="branch"
gh api -X POST "repos/$NEW_REPO/environments/production/deployment-branch-policies" \
  -f name="luci-*-v*" -f type="tag"
```

#### 第二步：配置 3 个 Variables（仓库级或 `production` 环境级均可）

| 变量名 | 当前值参考 | 用途 |
| :--- | :--- | :--- |
| `FEED_HOST` | `openwrt.eamonxg.fun` | 签名软件源与 `install.sh` 站点域名（渲染 `cloud/feed/wrangler.jsonc` 与安装脚本） |
| `HUB_HOST` | `themes.eamonxg.fun` | Themes Hub Worker 与 `/admin` 控制台域名 |
| `HUB_D1_ID` | `c81c7f2b-0651-47f2-bbd3-c576bf3d461f` | Cloudflare D1 数据库 `themes-hub` 的 UUID |

```bash
gh variable set FEED_HOST --body "openwrt.eamonxg.fun" -R "$NEW_REPO"
gh variable set HUB_HOST  --body "themes.eamonxg.fun" -R "$NEW_REPO"
gh variable set HUB_D1_ID --body "c81c7f2b-0651-47f2-bbd3-c576bf3d461f" -R "$NEW_REPO"
```

#### 第三步：配置 `production` 环境的 4 个 Secrets

| Secret 名称 | 用途与注意事项 |
| :--- | :--- |
| `CLOUDFLARE_API_TOKEN` | Wrangler 部署 Token（需具备当前账号下 Workers Scripts Write、D1 Write、Workers Routes Write 权限） |
| `CLOUDFLARE_ACCOUNT_ID` | 目标 Cloudflare Account ID |
| `USIGN_PRIVATE_KEY` | OpenWrt `opkg` 索引签名私钥（**必须与仓内 `cloud/feed/keys/eamonxg.pub` 严格配对**） |
| `APK_PRIVATE_KEY` | OpenWrt `apk` 索引签名 PEM 私钥（**必须与仓内 `cloud/feed/keys/eamonxg.pem` 严格配对**） |

```bash
gh secret set CLOUDFLARE_API_TOKEN  --env production -R "$NEW_REPO"
gh secret set CLOUDFLARE_ACCOUNT_ID --env production -R "$NEW_REPO"
gh secret set USIGN_PRIVATE_KEY     --env production -R "$NEW_REPO" < /path/to/eamonxg.sec
gh secret set APK_PRIVATE_KEY       --env production -R "$NEW_REPO" < /path/to/eamonxg.key.pem
```

> [!CAUTION]
> **切勿在未同步轮换公钥的情况下重新生成 `USIGN_PRIVATE_KEY` 或 `APK_PRIVATE_KEY`**：`deploy-feed.yml` 在部署前会使用仓内公钥 `cloud/feed/keys/eamonxg.{pub,pem}` 模拟真实路由器验签；私钥不匹配会直接阻断部署，若强行替换公钥则会导致存量已安装用户 `opkg update` / `apk update` 验签失败。

### 1.5 Cloudflare 侧配置说明

- **仅迁移 GitHub 仓库（Cloudflare 账号与域名不变）**：Cloudflare 侧**无需任何修改**，新仓配置好 1.4 节的变量与密钥即可无缝接管部署。
- **若同时迁移至全新 Cloudflare 账号或更换域名**：详见 [`cloud/README.md`](../cloud/README.md)，需在目标 Cloudflare 账号额外完成：
  1. 创建 D1 数据库 `themes-hub`（将新 UUID 填入 `HUB_D1_ID`）与 R2 存储桶 `themes-hub-assets`；
  2. 为 R2 存储桶配置 **Object lifecycle rule**：前缀 `draft/` 在 **1 天后自动删除**；
  3. 手动写入**不经由 GitHub Actions 注入**的 Hub Worker 运行时密钥（先运行 `cloud/hub/scripts/render-config.sh "$HUB_HOST" "$HUB_D1_ID"` 生成配置）：
     - `npx wrangler secret put ADMIN_TOKEN --config cloud/hub/wrangler.jsonc`
     - `npx wrangler secret put TICKET_SECRET --config cloud/hub/wrangler.jsonc`
     - `npx wrangler secret put ADMIN_TOKENS --config cloud/hub/wrangler.jsonc`（可选，多管理员审计名）

### 1.6 可选的 GitHub App / 自动化机器人迁移

- **Renovate / Dependabot**：若使用 Renovate GitHub App，在 GitHub App 设置中将授权从旧仓切换至 `$NEW_REPO`（`dependencies` 与 `security` 标签已内置于 `.github/labels.json`）。
- **AI Issue / PR Review Bot（如后续按需接入 Claude Action）**：
  - 需在新仓补配 `CLAUDE_CODE_OAUTH_TOKEN` Secret；
  - **注意架构提示词更新**：切勿直接复制旧分仓（`luci-theme-aurora` 等）遗留的工作流，必须将允许标签表对齐至 `.github/labels.json`，并将系统提示词指向根 [`AGENTS.md`](../AGENTS.md)（原生 CSS + 零 Tailwind 架构，旧提示词中“强制使用 Tailwind `@apply`”的规则已作废）。

---

## 2. 仓内硬编码仓库地址修改清单（Code Changes）

当仓库路径从 `eamonxg/openwrt-aurora` 变为 `<NEW_OWNER>/<NEW_REPO>` 时，需在仓内提交一笔更新 commit。

### 2.1 必改功能文件（漏改会导致构建或自动化异常）

| 文件路径 | 具体字段 / 行 | 漏改后果 |
| :--- | :--- | :--- |
| [`cloud/feed/packages.json`](../cloud/feed/packages.json) | `luci-theme-aurora`、`luci-theme-shadcn`、`luci-app-aurora-config` 三项的 `"repo"` | **严重**：`deploy-feed.yml` 每日构建与发版仍会去旧 GitHub 仓库拉取源码！ |
| [`.github/workflows/contributors.yml`](../.github/workflows/contributors.yml) | `if: github.repository == 'eamonxg/openwrt-aurora'` | 新仓定时任务与手动触发会被 `if` 条件直接跳过（也可改为 `!github.event.repository.fork` 一劳永逸） |
| [`.github/scripts/gen-contributors.mjs`](../.github/scripts/gen-contributors.mjs) | `process.env.GITHUB_REPOSITORY \|\| "eamonxg/openwrt-aurora"` | CI 内会自动读取 `GITHUB_REPOSITORY`，但本地直接运行脚本时会回退到旧仓 |

### 2.2 文档、徽章与元数据文件

- **根与子包文档**（CI 徽章、动态版本徽章、Releases 链接、`src-git` 与稀疏克隆命令）：
  - `README.md`、`README_zh.md`
  - `applications/luci-app-aurora-config/README.md`、`applications/luci-app-aurora-config/README_zh.md`
  - `themes/luci-theme-aurora/README.md`、`themes/luci-theme-aurora/README_zh.md`
  - `themes/luci-theme-shadcn/README.md`、`themes/luci-theme-shadcn/README_zh.md`
- **软件源落地页与包元数据**：
  - `cloud/feed/site/index.html`（页脚仓库外链）
  - `packages/devkit/package.json`、`packages/tokens/package.json`（`repository.url`）
- **工程规范与注释说明**：
  - `AGENTS.md`、`CLAUDE.md`、`themes/luci-theme-aurora/CLAUDE.md`、`themes/luci-theme-shadcn/CLAUDE.md`
  - `cloud/README.md`、`.github/actions/build-luci-package/README.md`
  - `stylelint.config.mjs`、`packages/devkit/vite/theme.js`、`packages/devkit/tools/verify-computed-styles.mjs`
- **若同时更换了 `FEED_HOST` / `HUB_HOST` 域名**，还需同步更新：
  - `.github/ISSUE_TEMPLATE/config.yml`、`.github/ISSUE_TEMPLATE/01-bug-report.yml`、`.github/ISSUE_TEMPLATE/03-feature-request.yml`
  - `applications/luci-app-aurora-config/` 中默认 Hub API 地址与各 `README*.md` 中的一键安装命令域名

### 2.3 一键精准替换命令与三条防踩坑红线

**推荐只精确替换完整仓库标识 `eamonxg/openwrt-aurora`**（不要单独全局替换 `eamonxg`）：

```bash
NEW_REPO="<NEW_OWNER>/<NEW_REPO>"

git grep -l 'eamonxg/openwrt-aurora' -- ':!docs/github-repo-migration.md' \
  | xargs perl -pi -e "s#eamonxg/openwrt-aurora#${NEW_REPO}#g"

# 若变更了软件包或构建脚本，重跑构建与全量校验确保产物与锁文件一致
corepack pnpm build
corepack pnpm lint:css
corepack pnpm test
git diff --stat
```

> [!WARNING]
> **严禁盲目全局替换单独的 `eamonxg` 字符串**，以下三处命名空间与本仓 GitHub 地址相互独立：
> 1. **仓内私有工作区包作用域 `@eamonxg/luci-theme-devkit` 与 `@eamonxg/luci-theme-tokens`**：二者均为 `"private": true` 并通过 `workspace:*` 本地链接，不发布到外部 npm，与 GitHub 组织/用户名无关，**无需改名**（若强行改名，必须同步修改所有 CSS/JS `@import`、`.github/workflows/ci.yml` 门禁正则、`pnpm-lock.yaml` 并重新执行 `corepack pnpm build`）。
> 2. **软件源签名密钥与源名 `cloud/feed/keys/eamonxg.{pub,pem}`、`"feed": "eamonxg"`**：直接对应存量路由器上的 `/etc/opkg/customfeeds.conf`、`/etc/apk/repositories.d/` 与公钥文件名，改名会导致老用户设备无法平滑更新。
> 3. **外部独立仓库 `eamonxg/luci`**：`cloud/feed/packages.json` 中的 `eamonxg/luci` 是承载 `luci-mod-dashboard` 拓扑分支的独立 LuCI 派生仓。除非该独立仓库也一并迁移，否则切勿替换。（预览图与架构图已收敛至仓内 `docs/assets/` 并采用相对路径引用，迁移仓库时自动跟随，无需修改。）

---

## 3. Git 历史、Tags 与 GitHub Releases 迁移（针对方式 B 新建仓）

若采用 **方式 A（GitHub 官方 Transfer）**，本节全部由 GitHub 自动完成，可直接跳至第 4 节。

若采用 **方式 B（新建空白目标仓库）**：

```bash
# 1) 推送主干与全部包版本 Tags（luci-theme-aurora-v* / luci-theme-shadcn-v* / luci-app-aurora-config-v*）
git remote add target "git@github.com:${NEW_REPO}.git"
git push target main
git push target --tags

# 2) 将旧仓所有历史 GitHub Releases（含 .apk / .ipk / SHA256SUMS 二进制附件与 Release Notes）原样搬运至新仓
tmpdir="$(mktemp -d)"
for tag in $(gh release list -R "$OLD_REPO" --limit 100 --json tagName --jq '.[].tagName' | tac); do
  echo "==> Migrating release $tag"
  rel_dir="$tmpdir/$tag"
  mkdir -p "$rel_dir"
  meta="$(gh release view "$tag" -R "$OLD_REPO" --json name,body,isPrerelease)"
  title="$(jq -r '.name' <<<"$meta")"
  prerel="$(jq -r '.isPrerelease' <<<"$meta")"
  jq -r '.body' <<<"$meta" > "$rel_dir/NOTES.md"
  gh release download "$tag" -R "$OLD_REPO" -D "$rel_dir/assets"

  flags=(--title "$title" --notes-file "$rel_dir/NOTES.md")
  [ "$prerel" = "true" ] && flags+=(--prerelease)
  gh release create "$tag" "$rel_dir/assets"/* -R "$NEW_REPO" "${flags[@]}"
done
rm -rf "$tmpdir"

# 3) 切换本地默认 origin 指向新仓
git remote set-url origin "git@github.com:${NEW_REPO}.git"
git remote remove target
```

---

## 4. 切换后验收与旧仓收尾 Checklist

- [ ] **旧仓立即停用定时工作流（最优先）**：若旧仓仍保留未删，**立即前往旧仓 *Actions* 页面 Disable `Build and Deploy Feed` 与 `Update Contributors`**。否则旧仓每天 `19:25 UTC` 的定时任务仍会读取旧仓源码向同一个 Cloudflare Worker 部署，与新仓互相覆盖！
- [ ] **新仓标签与自动打标验收**：访问 `https://github.com/<NEW_OWNER>/<NEW_REPO>/issues/new/choose`，确认 3 套结构化表单（Bug Report / Plugin & Firmware Compatibility / Feature Request）及底部软件源外链正常展示，提交测试 Issue 后 `Auto Label Issues & PRs` 能自动补齐 `pkg:*` 或 `area:*` 标签。
- [ ] **新仓 CI 与软件源预演验收**：
  - 确认主干 `CI` 工作流全绿；
  - 在新仓 *Actions → Build and Deploy Feed → Run workflow* 中勾选 **`dry_run: true`** 跑通一次完整构建与本地模拟设备验签，确认无误后再执行正式部署；
  - 在新仓触发一次 `Deploy Themes Hub` 确认 `/api/v1/ping` 冒烟测试返回 `200`。
- [ ] **旧仓归档与引导（方式 B）**：在旧仓顶层 `README.md` 置顶标注新仓地址与新 `src-git` 源地址，并在 *Settings → General → Danger Zone → Archive this repository* 将旧仓设为只读归档。
