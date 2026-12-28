# 从干净源码包发布

使用 Git 版 ZIP 解压后的目录。包内不带 .git、远端地址和作者身份。首次上传前检查 LICENSE 与上游声明，确认所需发布权限。使用 Git 命令行可保留 .github 和 .gitignore 等隐藏文件。

```bash
git init -b main
git add .
git status --short
git diff --cached --check
git commit -m "Release dsh-running-club v2.0.1"
git tag v2.0.1
```

在自己的 Git 平台创建空仓库，确认提交没有个人资料后，将下面的 URL 替换为自己的仓库地址。已存在的仓库请用新分支合并，勿强制推送。

```bash
git remote add origin https://github.com/YOUR-ACCOUNT/dsh-running-club.git
git push -u origin main
git push origin v2.0.1
```

可在 Release 附上干净 Git 版 ZIP，简介可用 docs/视频演示.md 的最后一段。不要附个人版 ZIP 或完整档案导出。发布前运行 `node tests/offline.cjs`，核对 topics.json 无私人更新。华为独立包请另建仓库，发布后可在设备表为项目名补上仓库链接。若从旧合集迁移，删除新分支里旧连接器源码和旧 Python 工作流前，先确认运行中的连接器已迁到独立目录。
