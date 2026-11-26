const fs = require("node:fs/promises");
const path = require("node:path");
const { settings, fixture } = require("./workflow-fixture.cjs");
async function run({ window, service, output, app, errors, trayLifecycle }) {
  const stages = [];
  let timer = setTimeout(() => {
    errors.push("Desktop smoke timeout");
    app.exit(1);
  }, 90000);
  const js = (code) => window.webContents.executeJavaScript(code, true);
  const wait = async (fn, label) => {
    const until = Date.now() + 20000;
    while (Date.now() < until) {
      if (await fn()) {
        stages.push(label);
        console.log("workflow-smoke: " + label);
        return;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    await fs.writeFile(path.join(output, 'wait-diagnostics.json'), JSON.stringify({ label, state: await js(`(()=>{const f=document.querySelector('iframe[title="灵感画布"]');return {body:document.body.innerText,frameUrl:f?.src,frameReady:f?.contentDocument?.readyState,frameBody:f?.contentDocument?.body.innerText}})()`) }, null, 2));
    throw new Error("等待失败：" + label);
  };
  const click = async (text) => {
    await wait(
      () =>
        js(
          `(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(text)});return !!b&&!b.disabled;})()`,
        ),
      "按钮就绪：" + text,
    );
    const found = await js(
      `(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(text)});if(!b||b.disabled)return false;b.click();return true;})()`,
    );
    if (!found) throw new Error("按钮不可操作：" + text);
  };
  const input = async (selector, value) =>
    js(
      `(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)throw Error('输入框未找到');Object.getOwnPropertyDescriptor(el instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event('input',{bubbles:true}));})()`,
    );
  const send = async () => {
    await wait(
      () =>
        js(
          "!!document.querySelector('button[aria-label=发送任务]')&&!document.querySelector('button[aria-label=发送任务]').disabled",
        ),
      "任务输入可提交",
    );
    await js("document.querySelector('button[aria-label=发送任务]').click()");
  };
  try {
    await service.call("settings.save", settings);
    await wait(
      () => js("!!document.querySelector('.studio-shell')"),
      "工作台启动",
    );
    if (trayLifecycle) {
      // Start from a shown native window, as a user's close action does.
      // STARTUPINFO's windowsHide can suppress the process's first ShowWindow.
      trayLifecycle.show();
      await wait(() => window.isVisible(), "原生窗口显示");
      await new Promise((resolve) => {
        window.once("close", () => setTimeout(resolve, 100));
        window.close();
      });
      if (window.isDestroyed() || window.isVisible())
        throw Error("关闭窗口未转入托盘");
      trayLifecycle.show();
      await wait(() => window.isVisible(), "托盘恢复实际窗口");
      window.hide();
      stages.push("原生托盘关闭与恢复");
    }
    const { clipboard, ClipboardItem } = require("electron");
    // A fresh Windows clipboard can expose an empty item with no MIME types.
    // ClipboardItem requires at least one type; an empty clipboard restores clear.
    const savedClipboard = await Promise.all((await clipboard.read()).filter(item => item.types.length > 0).map(async item =>
      new ClipboardItem(Object.fromEntries(await Promise.all(item.types.map(async type => [type, await item.getType(type)]))))
    ));
    try {
      await js(
        'window.workflow.copyText("Twin Stars offline clipboard validation")',
      );
      if (
        (await clipboard.readText()) !==
        "Twin Stars offline clipboard validation"
      )
        throw Error("原生剪贴板复制失败");
      stages.push("原生剪贴板复制");
    } finally {
      if (savedClipboard.length) await clipboard.write(savedClipboard);
      else await clipboard.clear();
    }
    await click("新建项目");
    await wait(
      () =>
        js(
          "!!document.querySelector('dialog[open] input[aria-label=项目名称]')",
        ),
      "新建项目弹窗",
    );
    await input("input[aria-label=项目名称]", "六图完整验收");
    await js("document.querySelector('input[type=radio][value=production]').click()");
    await click("创建项目");
    let p;
    await wait(async () => {
      const rows = await service.store.list();
      if (rows.length) {
        p = await service.store.get(rows[0].id);
        return true;
      }
      return false;
    }, "新建项目");
    await wait(()=>js("!!document.querySelector('.task-column')&&!document.querySelector('dialog[open]')"), '视觉制作项目已打开');
    const f = await fixture();
    await click('新建项目');
    await wait(() => js("!!document.querySelector('dialog[open] input[aria-label=项目名称]')"), '独立画布项目弹窗');
    await input('input[aria-label=项目名称]', '独立灵感画布验收');
    await click('创建项目');
    await wait(() => js("!!document.querySelector('iframe[title=\"灵感画布\"]')?.contentDocument?.querySelector('.agent-sidebar-heading')"), '灵感画布原生协议与桥接启动');
    const canvasProject = (await service.store.list()).find(row=>row.kind==='canvas');
    const canvasSession = (await service.store.get(canvasProject.id)).activeSessionId;
    await js(`(()=>{const frame=document.querySelector('iframe[title="灵感画布"]');const w=frame.contentWindow;const input=frame.contentDocument.querySelector('input[type="file"][accept="image/*"]');const bytes=Uint8Array.from(atob(${JSON.stringify(f.bytes.toString('base64'))}),c=>c.charCodeAt(0));const dt=new w.DataTransfer();dt.items.add(new w.File([bytes],'画布产品.png',{type:'image/png'}));input.files=dt.files;input.dispatchEvent(new w.Event('change',{bubbles:true}));})()`);
    await wait(async () => (await service.store.get(canvasProject.id)).files.some(file => file.canvas && file.mime.startsWith('image/')), '画布图片原件保存');
    const canvasTask = await service.call('canvas.invoke',{projectId:canvasProject.id,sessionId:canvasSession,command:'submit_generation',args:{request:{prompt:'离线画布验收图片',size:'128x128',imageSize:'1K'}}});
    await wait(async()=> (await service.call('canvas.invoke',{projectId:canvasProject.id,sessionId:canvasSession,command:'get_generation_status',args:{taskId:canvasTask.taskId}})).status==='completed','画布异步生成保存');
    await js("document.querySelector('iframe[title=\"灵感画布\"]').contentDocument.querySelector('.bar > button').click()");
    await wait(()=>js("!!document.querySelector('iframe[title=\"灵感画布\"]').contentDocument.querySelector('.canvas-recovery-panel article button')"),'原请求记录可查询');
    await js("document.querySelector('iframe[title=\"灵感画布\"]').contentDocument.querySelector('.canvas-recovery-panel article button').click()");
    await wait(()=>js("document.querySelector('iframe[title=\"灵感画布\"]').contentDocument.querySelectorAll('.workflow-node').length > 0"),'原请求结果回到画布');
    await js("document.querySelector('button[aria-label=\"打开项目 六图完整验收\"]').click()");
    await wait(()=>js("!!document.querySelector('.task-column')"),'切换回制作任务');
    const canvasScene = JSON.parse(await service.call('canvas.invoke',{projectId:canvasProject.id,sessionId:canvasSession,command:'read_canvas_scene',args:{projectId:'default'}}));
    if(canvasScene.elements.filter(e=>e.type==='image').length<2) throw Error('切换前画布没有完整保存');
    stages.push('离开画布前保存原图与取回结果');
    await js("document.querySelector('button[aria-label=\"打开项目 独立灵感画布验收\"]').click()");
    await wait(()=>js("!!document.querySelector('.canvas-project-header')"),'打开独立画布项目');
    const previousCanvasCount = (await service.store.get(canvasProject.id)).sessions.length;
    await click('新建画布');
    await wait(async()=>{
      const current = await service.store.get(canvasProject.id);
      return current.sessions.length === previousCanvasCount + 1 && await js(`(()=>{const f=document.querySelector('iframe[title="灵感画布"]');return !!f?.contentDocument?.querySelector('.canvas-start-card') && new URL(f.src).searchParams.get('session')===${JSON.stringify(current.activeSessionId)}})()`);
    },'连续新建独立画布');
    await js("document.querySelector('button[aria-label=\"打开项目 六图完整验收\"]').click()");
    await wait(()=>js("!!document.querySelector('.task-column')"),'等待画布全部写入后切换');
    async function upload(role, label, name, data) {
      await wait(
        () =>
          js(
            `!!document.querySelector('button[aria-controls="project-upload-${role}"]')`,
          ),
        "上传分组就绪 " + role,
      );
      await js(
        `document.querySelector('button[aria-controls="project-upload-${role}"]').click()`,
      );
      await wait(
        () =>
          js(
            `!!document.querySelector('input[aria-label="上传${label}"]')&&!document.querySelector('input[aria-label="上传${label}"]').disabled`,
          ),
        "上传界面就绪 " + role,
      );
      await js(
        `(()=>{const input=document.querySelector('input[aria-label="上传${label}"]');const raw=atob(${JSON.stringify(data)}),bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));const dt=new DataTransfer();dt.items.add(new File([bytes],${JSON.stringify(name)}));input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));})()`,
      );
      await wait(async () => {
        const value = await service.store.get(p.id);
        return value.sources.some(
          (s) =>
            s.status === "ready" &&
            value.files.find((f) => f.id === s.fileId)?.role === role,
        );
      }, "专项上传 " + role);
      await new Promise((r) => setTimeout(r, 250));
    }
    await upload("product", "产品资料", "产品.png", f.bytes.toString("base64"));
    await upload(
      "requirements",
      "图需 / 已有方案",
      "图需.md",
      Buffer.from("制作六张商品图，128 × 128，绿色，无文案").toString("base64"),
    );
    await input('textarea[aria-label="任务要求"]', "制作六张商品图");
    await send();
    await wait(
      async () => (await service.store.get(p.id)).run.state === "awaiting_plan",
      "完成方案",
    );
    await js(
      "[...document.querySelectorAll('button')].find(b=>b.textContent.includes('图需概览')).click()",
    );
    await wait(
      () => js("!!document.querySelector('.inspector-body textarea')"),
      "图需编辑器就绪",
    );
    await js("document.querySelector('.requirement-editor').open=true");
    await input(".inspector-body textarea", "用户未保存的风格草稿");
    await service.runner.idle(p.id);
    const planBefore = await service.hydrate(await service.store.get(p.id));
    const canonical = planBefore.files.find(
      (f) => f.kind === "working" && f.name === "图需.json",
    );
    await service.call("file.edit", {
      projectId: p.id,
      fileId: canonical.id,
      expectedVersion: canonical.versions.at(-1).id,
      content: JSON.stringify({ ...planBefore.plan, style: "后台更新的风格" }),
    });
    await wait(
      () =>
        js(
          "document.body.innerText.includes('图需已有新版本')&&document.querySelector('.inspector-body textarea').value==='用户未保存的风格草稿'",
        ),
      "后台更新保留未保存草稿",
    );
    await click("保存图需新版本");
    await wait(
      () =>
        js(
          "document.body.innerText.includes('文件已更新，请载入最新版本后再保存')",
        ),
      "拒绝覆盖较新版本",
    );
    await click("放弃当前编辑并载入最新版");
    await wait(
      () =>
        js(
          "document.querySelector('.inspector-body textarea').value==='后台更新的风格'",
        ),
      "明确载入新版本",
    );
    await wait(
      () =>
        js(
          "[...document.querySelectorAll('button')].some(b=>b.textContent==='确认方案并生成样图'&&!b.disabled)",
        ),
      "显示方案确认",
    );
    await click("确认方案并生成样图");
    await wait(
      async () =>
        (await service.store.get(p.id)).run.state === "awaiting_sample",
      "完成一张样图",
    );
    await wait(
      () =>
        js(
          "[...document.querySelectorAll('button')].some(b=>b.textContent==='确认样图并批量制作'&&!b.disabled)",
        ),
      "显示样图确认",
    );
    await click("确认样图并批量制作");
    await wait(async () => {
      const value = await service.store.get(p.id);
      return (
        value.run.state === "awaiting_review" &&
        value.run.jobs.filter((j) => j.status === "completed").length === 6
      );
    }, "连续完成其余五张");
    await wait(
      () => js("document.querySelectorAll('.history-image').length===6"),
      "显示六张实际结果",
    );
    const originalJobs = (await service.store.get(p.id)).run.jobs.map(
      (j) => j.id,
    );
    await js("document.querySelectorAll('.history-image input')[2].click()");
    await click("返修");
    await input(
      'textarea[aria-label="任务要求"]',
      "返修这张图片：第 3 张背景换成庭院，其他不动",
    );
    await send();
    await wait(async () => {
      const v = await service.store.get(p.id);
      return (
        v.run.state === "awaiting_review" &&
        v.run.jobs.length === 7 &&
        v.run.jobs.at(-1).status === "completed"
      );
    }, "指定第三张返修");
    const repaired = await service.store.get(p.id);
    if (
      repaired.run.jobs.at(-1).slotId !== "image-3" ||
      !originalJobs.every((id) => repaired.run.jobs.some((j) => j.id === id))
    )
      throw Error("返修影响范围错误");
    await wait(
      () =>
        js(
          "document.querySelectorAll('.history-image').length===7&&document.querySelectorAll('.history-image')[2].textContent.includes('旧版本')",
        ),
      "显示返修新版本并保留其他五张",
    );
    await js(
      "[...document.querySelectorAll('.history-image input')].filter(el=>el.checked).forEach(el=>el.click())",
    );
    await new Promise((r) => setTimeout(r, 200));
    await js(
      "[...document.querySelectorAll('.history-image')].filter(el=>!el.textContent.includes('旧版本')).forEach(el=>el.querySelector('input').click())",
    );
    await wait(
      () =>
        js(
          "[...document.querySelectorAll('.history-results footer button')].filter(b=>b.textContent.trim()==='采用'&&!b.disabled).length===3",
        ),
      "各历史批次可采用",
    );
    for (let index = 0; index < 3; index++) {
      await wait(
        () =>
          js(
            `!document.querySelectorAll('.history-results')[${index}].querySelector('footer button').disabled`,
          ),
        `第 ${index + 1} 批结果可采用`,
      );
      await js(
        `document.querySelectorAll('.history-results')[${index}].querySelector('footer button').click()`,
      );
      await wait(
        async () =>
          Object.values(
            (await service.hydrate(await service.store.get(p.id))).adopted,
          ).filter(Boolean).length === [1, 5, 6][index],
        `第 ${index + 1} 批采用已保存`,
      );
    }
    await wait(
      async () =>
        Object.values(
          (await service.hydrate(await service.store.get(p.id))).adopted,
        ).filter(Boolean).length === 6,
      "批量采用",
    );
    await wait(
      () =>
        js(
          "[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='导出采用结果'&&!b.disabled)",
        ),
      "交付按钮就绪",
    );
    await click("导出采用结果");
    await wait(
      async () => (await service.store.get(p.id)).run.state === "completed",
      "导出已采用的六图",
    );
    const { unzipSync } = require("fflate");
    const archive = unzipSync(
      await fs.readFile(path.join(output, "交付验收.zip")),
    );
    if (
      Object.keys(archive).filter(
        (k) => k.startsWith("成图/") && k.endsWith(".png"),
      ).length !== 6
    )
      throw Error("交付图片数量错误");
    await click("查看完整方案");
    await wait(
      () =>
        js(
          "!!document.querySelector('.direction-strip')&&document.querySelector('.task-status')?.textContent.includes('6 已采用')",
        ),
      "最终界面状态同步",
    );
    if (
      await js(
        "[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='确认方案并生成样图')",
      )
    )
      throw Error("交付完成后不应重新显示方案确认入口");
    await js(
      "document.querySelector('.conversation').scrollTop=document.querySelector('.conversation').scrollHeight",
    );
    await new Promise((r) => setTimeout(r, 350));
    await fs.mkdir(output, { recursive: true });
    await fs.writeFile(
      path.join(output, "desktop-smoke.png"),
      (
        await window.webContents.capturePage(undefined, {
          stayHidden: true,
          stayAwake: true,
        })
      ).toPNG(),
    );
    const text = await js("document.body.innerText");
    for (const removed of [
      "无限画布",
      "微信",
      "MCP",
      "Agent 群",
      "独立图片编辑器",
    ])
      if (text.includes(removed)) throw Error("已移除模块仍显示：" + removed);
    const issues = await js(
      `(()=>{
        const issues=[...document.querySelectorAll('button,input,textarea,select')].filter(e=>{
          const rect=e.getBoundingClientRect();
          if(!rect.width||!rect.height)return false;
          let right=rect.right;
          for(let parent=e.parentElement;parent;parent=parent.parentElement){
            if(/auto|scroll|hidden|clip/.test(getComputedStyle(parent).overflowX))right=Math.min(right,parent.getBoundingClientRect().right);
          }
          return right>innerWidth+2;
        }).map(e=>e.outerHTML.slice(0,100));
        if(document.documentElement.scrollWidth>innerWidth+2)issues.push('页面宽度溢出');
        return issues;
      })()`,
    );
    if (issues.length) throw Error("界面横向溢出 " + issues.join(","));
    await click("复用为新任务");
    await wait(
      async () => (await service.store.list()).length === 2,
      "复用为新项目",
    );
    const reusedId = (await service.store.list()).find(
      (row) => row.id !== p.id,
    ).id;
    const reused = await service.store.get(reusedId);
    if (reused.run.jobs.length || reused.run.approvals.length)
      throw Error("复用继承了旧制作或确认记录");
    await wait(
      () =>
        js(
          "document.querySelector('.task-header h1')?.textContent.includes('新任务')&&[...document.querySelectorAll('.project-tools button')].some(b=>b.textContent.trim()==='复用为新任务'&&!b.disabled)",
        ),
      "新项目界面完成切换",
    );
    await click("设置与连接");
    await wait(
      () => js("document.querySelectorAll('.configured-model').length===2"),
      "模型设置已载入",
    );
    await js(
      "document.querySelector('button[aria-label^=\"编辑模型 \"]').click()",
    );
    await wait(
      () => js("!!document.querySelector('dialog[open]')"),
      "模型弹窗就绪",
    );
    await input(
      "dialog input[placeholder='默认使用模型 ID']",
      "未保存的模型名称",
    );
    await service.call("project.rename", {
      projectId: reusedId,
      name: "触发工作台刷新",
    });
    await wait(
      () =>
        js(
          `window.workflow.call('project.get',{projectId:${JSON.stringify(reusedId)}}).then(p=>p.name==='触发工作台刷新')`,
        ),
      "后台刷新已到达设置页面",
    );
    if (
      !(await js(
        "document.querySelector('dialog input[placeholder=\"默认使用模型 ID\"]').value==='未保存的模型名称'",
      ))
    )
      throw Error("后台刷新覆盖了模型草稿");
    await input(
      "dialog input[placeholder='https://api.example.com/v1']",
      "https://example.invalid/v1/chat/completions",
    );
    await input(
      "dialog input[type=password]",
      "offline-validation-placeholder",
    );
    await click("保存配置");
    await wait(
      () =>
        js(
          "document.body.innerText.includes('模型配置已保存')&&!document.querySelector('dialog[open]')",
        ),
      "保存规范化接口与加密凭据",
    );
    const bindingCorrect = await js(
      "window.workflow.credentials('list').then(rows=>rows.some(r=>r.id==='fixture-text'&&r.baseUrl==='https://example.invalid/v1'))",
    );
    if (!bindingCorrect) throw Error("凭据未绑定规范化接口地址");
    await click("新建项目");
    await input("input[aria-label=项目名称]", "普通对话验收");
    if (!await js("document.querySelector('input[name=project-kind][value=canvas]').checked")) throw Error('灵感画布未作为默认独立模式');
    await new Promise(r => setTimeout(r, 400));
    await fs.writeFile(path.join(output, 'new-project-modes.png'), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG());
    await click("取消");
    await service.call('project.create', {name:'普通对话验收',projectMode:'chat'});
    window.webContents.send('workflow:changed', {});
    await wait(()=>js("!!document.querySelector('button[aria-label=\"打开项目 普通对话验收\"]')"),'已有普通对话保留在项目列表');
    await js("document.querySelector('button[aria-label=\"打开项目 普通对话验收\"]').click()");
    await wait(() => js("!!document.querySelector('.ordinary-chat')"), "进入普通对话，无需项目文件");
    if (await js("!!document.querySelector('.ordinary-chat .task-steps,.ordinary-chat .project-sidebar')")) throw Error('普通对话混入视觉流程');
    await input('textarea[aria-label=普通对话输入]', '你好，记住这是一段普通对话');
    await js("document.querySelector('button[aria-label=发送消息]').click()");
    await wait(() => js("document.querySelector('textarea[aria-label=普通对话输入]').value===''&&!!document.querySelector('.ordinary-chat .message.assistant')"), '普通消息发送清空并显示回复');
    await click('生成图片');
    await js("(()=>{const el=document.querySelector('select[aria-label=图片比例]');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(el,'16:9');el.dispatchEvent(new Event('change',{bubbles:true}));})()");
    await js("(()=>{const el=document.querySelector('select[aria-label=图片分辨率]');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(el,'1K');el.dispatchEvent(new Event('change',{bubbles:true}));})()");
    await input('textarea[aria-label=普通对话输入]', '午后海边的一只橙色猫');
    await js("document.querySelector('button[aria-label=生成图片]').click()");
    await wait(() => js("!!document.querySelector('.chat-image-result img')&&document.querySelector('textarea[aria-label=普通对话输入]').value===''"), '按提示词与固定比例生图');
    const chatRow = (await service.store.list()).find(row => row.name === '普通对话验收');
    const chatProject = await service.store.get(chatRow.id);
    const chatReply = chatProject.sessions[0].messages.at(-1);
    const chatMeta = await require('sharp')(await service.store.bytes(chatProject.files.find(f => f.id === chatReply.imageIds[0]))).metadata();
    if (chatMeta.width !== 1024 || chatMeta.height !== 576 || chatReply.prompt !== '午后海边的一只橙色猫') throw Error('普通对话生图参数不一致');
    if (chatProject.sources.length || chatProject.run.jobs.length || chatProject.run.approvals.length) throw Error('普通对话误启动视觉工作流');
    stages.push('实际图片尺寸、原提示词与普通模式隔离');
    await wait(() => js("!document.querySelector('.chat-pending')&&document.querySelector('.chat-image-result img')?.complete"), '图片加载完成且输入恢复可用');
    await js("document.querySelector('.ordinary-chat-scroll').scrollTop=document.querySelector('.ordinary-chat-scroll').scrollHeight");
    await new Promise(r => setTimeout(r, 400));
    await fs.writeFile(path.join(output, 'ordinary-chat.png'), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG());
    await js("document.querySelector('button[aria-label=查看生成图片]').click()");
    await wait(() => js("!!document.querySelector('.chat-image-dialog[open] img')"), '图片可放大查看');
    await js("document.querySelector('button[aria-label=关闭图片]').click()");
    await fs.writeFile(
      path.join(output, "report.json"),
      JSON.stringify(
        {
          ok: true,
          stages,
          errors,
          provider:
            "real parsing worker; deterministic offline model fixture; no live API calls",
          version: app.getVersion(),
        },
        null,
        2,
      ),
    );
    clearTimeout(timer);
    await service.close();
    app.exit(0);
  } catch (error) {
    errors.push(error.stack);
    await fs.mkdir(output, { recursive: true });
    await fs.writeFile(
      path.join(output, "report.json"),
      JSON.stringify({ ok: false, stages, errors }, null, 2),
    );
    try {
      await fs.writeFile(
        path.join(output, "failure.png"),
        (await window.webContents.capturePage()).toPNG(),
      );
    } catch {}
    clearTimeout(timer);
    app.exit(1);
  }
}
module.exports = { run };
