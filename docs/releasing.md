# 发布

本项目是无构建步骤、无运行时依赖的 DSH 预设包。版本以 `package.json` 为准，使用公开 GitHub 仓库和 npm 的 `latest` 分发渠道。首次发布采用 npm CLI；仓库未配置自动发布。

## 发布前

1. 确认 Git 工作区只包含本次发布的改动。
2. 更新版本和说明，检查仓库 URL 指向 `qinyuanj/dsh-preset-ptc-lean`。
3. 安装开发依赖并校验：

   ```sh
   npm install
   npm test
   npm run check:ptc -- --ptc /path/to/shipped/ptc.patch.yml
   npm pack --dry-run
   ```

4. 执行 `npm pack`，核对归档仅包含预设配置、运行时模块、图标、两份 locale、README 和 package.json。配置和运行时模块应与源码一致，不打包 profile、凭据、日志或开发依赖。
5. 用实际归档在独立目录执行 `npm install --ignore-scripts`，确认运行时模块可导入。DSH 完整行为应在对应 DSH 版本中验证；模块导入不代替完整会话验收。
6. 核对 `gh api user`、Git remote 和 `npm whoami`。提交并推送已核验的源码。

## 发布与核验

首次发布需要 npm 登录及账户要求的双因素认证。只发布核验过的归档，例如：

```sh
npm publish ./dsh-preset-ptc-lean-1.0.0.tgz --access public --registry=https://registry.npmjs.org/
npm view dsh-preset-ptc-lean@1.0.0 version dist.integrity dist.tarball --registry=https://registry.npmjs.org/
```

确认 registry 的版本、文件清单和归档完整性与本地一致后，在对应源码提交上创建并推送 `v<version>` tag。发布报错或超时时，先查询 registry；不要在状态不明时直接重试。npm 版本不可覆盖。

## OPS 与凭据

OPS 是可选的 profile 接入，配置示例见 README。发布此包不更改任何人的 OPS 配置。不要将 `.npmrc`、token、profile 配置或本机迁移辅助代码提交到仓库。

若以后采用 GitHub Actions OIDC，须在 npm 包已经存在后，由包维护者配置对应仓库、工作流文件和环境的 trusted publisher。当前仓库没有宣称已完成该配置。
