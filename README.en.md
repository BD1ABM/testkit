# TestKit · Software testing toolkit

[简体中文](README.md) · English

TestKit helps QA engineers prepare test data for forms, file uploads, and Excel imports. It processes data in your browser and requires no sign-in.

For example, an employee import accepts whole-number ages from 18 to 60. The **default Excel example** turns one fictional employee record into 10 workbooks and a checklist. In X04, only the age changes from 30 to 17. The import is expected to reject that record.

The app is in Simplified Chinese. This guide gives the exact labels to look for on screen.

![A recording of the built-in Excel example through download, followed by TestKit’s own readback view of the actual ZIP. X04 changes only the age in B2, from 30 to 17. Rejection is expected. The checklist leaves the actual result and notes blank.](docs/assets/excel-import-demo.gif)

The built-in two-column example starts with a recording of the workflow and download. TestKit’s own closing view reads the actual ZIP. X04 changes only the age in B2, from 30 to 17, and is expected to be rejected. [Open full-size GIF](docs/assets/excel-import-demo.gif) · [View still image](docs/assets/excel-import-demo-still.png)

## Four tools to try

- **整数边界值** (Integer boundary values). Enter 18 in **最小值** (minimum) and 60 in **最大值** (maximum), then click **生成用例** (Generate cases). The values are 17, 18, 19, 59, 60, and 61. Only 17 and 61 are expected to be rejected.
- **特殊测试数据** (Special test data). Browse 12 samples. Enter `U+200B` in **搜索样本** (Search samples) to find the only match, **零宽空格** (zero-width space).
- **指定大小文件生成器** (File size generator). **下载单个 TXT** downloads one TXT at the selected size. **下载 ZIP（3 个文件）** downloads three TXT files in a ZIP. The default limit of 5 MiB is 5,242,880 bytes. The preview shows 5,242,879, 5,242,880, and 5,242,881 bytes for the three files.
- **Excel 导入测试** (Excel import testing). Try the built-in example below, or load a local XLSX that follows the template rules, configure field rules, and download a test package.

## Run locally

With the source code already on your computer, open a terminal in the project directory that contains `package.json`. Node.js 24 LTS is recommended. Check your Node.js and npm versions, then install from the lockfile and start the app.

```sh
node --version
npm --version
npm ci
npm run dev
```

Open the local URL printed in the terminal and leave the command running while you use the app. You can generate and inspect the first package with a browser and a spreadsheet app.

## Generate and check your first Excel package

1. On the home page, open **Excel 导入测试** (Excel import testing). Click **使用示例** (Use example) and then **预览用例** (Preview test cases). Keep the default settings throughout. The built-in example needs no upload.
2. Check the preview for 10 cases, with 5 marked **应通过** (expected to be accepted) and 5 marked **应拒绝** (expected to be rejected). In X01, expand **核对完整基准行** (Review the full baseline row). Verify that A2 **工号** (employee ID) shows `00123` as **文本** (text) and B2 **年龄** (age) shows 30 as **数值** (number). In X04, verify that B2 alone changes from the number 30 to the number 17. It is below the minimum of 18, so the expected result is **应拒绝**.
3. Click **下载测试包 ZIP** (Download the ZIP package). Extract `testkit-import.zip`, or open the extracted folder if your browser unpacked it automatically. The `cases/` folder contains `X01.xlsx` through `X10.xlsx`, and `checklist.xlsx` is at the root.
4. Open the `Data` sheet in `cases/X01.xlsx` and `cases/X04.xlsx`. A2 is text `00123` in both. B2 is the number 30 in X01 and the number 17 in X04. In the `Checklist` sheet of `checklist.xlsx`, X04 is on row 5. D5 shows `B2`, E5 shows 30, F5 shows 17, and G5 shows **应拒绝**. I5 (**实际结果**, Actual result) and J5 (**备注**, Notes) are blank.
5. TestKit calculates the expected result from the configured rules. To verify actual behavior, import X04 into your system's test environment and record what happened in I5 and J5. Restore the same starting state before each import so a duplicate employee ID cannot affect the outcome.

## Limits and privacy

- **Local processing.** No account is required. TestKit processes the data in your browser. Use fictional records and manage downloaded files and clipboard contents yourself. Reloading clears the temporary input on the page.
- **Simple XLSX templates.** A workbook must contain exactly one worksheet. If it has several, make a copy and keep only the sheet you want to test. Put consecutive text headers in row 1 starting at A1 and one baseline record in row 2. Explicitly configure the rules after loading the file. Enter identifiers with leading zeros or very long digits as text from the original source. Formulas, date cells, and merged cells are unsupported. Exports omit styles, conditional formatting, and data validation rules. [Template requirements (Chinese)](docs/M6-PRD.md)
- **File size checks.** The generated TXT files test byte limits. Use files in the required format to verify format-specific upload rules.
- **Desktop browsers.** Compatibility targets the stable desktop releases of Chrome, Safari, Microsoft Edge, and Firefox. In Safari 26.6.2, copying the combining-accent sample wrote `U+0065 U+0301`, while a real paste into the test page produced `U+00E9`. When testing paste, read the code points received by the target. When testing input length, you can construct the original sequence directly and read back the field value. [Exact code-point verification (Chinese)](docs/MANUAL-TEST.md#组合音标精确验证)
- **Verification scope.** Narrow desktop viewports and physical phones are tracked separately. Physical phones, holding Enter on a physical keyboard in Safari, and Escape in the system file picker remain unverified. Cloud runs on GitHub Actions and Ubuntu system dependency installation are pending. [Browser regression report (Chinese)](docs/M7.2-TEST-REPORT.md) · [Safari follow-up (Chinese)](docs/M7.2-SA2-TEST-REPORT.md) · [Roadmap (Chinese)](docs/ROADMAP.md)

## Optional three-column template

After the built-in example, load [02-department.xlsx](examples/excel-import/02-department.xlsx). Set A2 to **文本必填** (required text), leave B2 as **仅保留** (keep the value), and set C2 to **整数范围** (integer range). Select **必填** (required), set the limits to 18 and 60, then click **预览用例** (Preview test cases). B2 stays as the text `研发` (Research and Development), and X04 changes the age in C2. [Three-column walkthrough (Chinese)](docs/MANUAL-TEST.md#进阶三列模板)

## Developer checks

After `npm ci`, run these from the project directory. The build runs TypeScript checks before writing the static site to `dist/`. Playwright uses its own Chromium, which the installation command below downloads. Stop any preview server using the test port before running the end-to-end tests.

```sh
npm test
npm run build
npx playwright install chromium --only-shell
env -u TESTKIT_BROWSER_CHANNEL npm run test:e2e
```

To serve the production build locally, run `npm run preview` and open the URL printed in the terminal.

[Manual checks (Chinese)](docs/MANUAL-TEST.md) · [Product requirements (Chinese)](docs/PRD.md) · [Integer boundary fixtures](examples/integer-boundaries.json)

## License

The [MIT License](LICENSE) covers the parts of TestKit’s code, documentation, test fixtures, demo assets, and project icon that the project has the right to license. Third-party materials remain under their respective licenses.

See [Third-party notices](public/THIRD_PARTY_NOTICES.txt) for upstream licenses and credits for website code and icons shown in the README.

## Report a bug

Copy the body of the [bug report template](.github/ISSUE_TEMPLATE/bug_report.md) and fill it in once, in Chinese or English. Use only fictional or sanitized examples.

To reproduce a problem, improve the docs, or add tests, see the [contributing guide](CONTRIBUTING.md#english).
