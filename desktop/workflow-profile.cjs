const path = require("node:path");
const { atomic, read } = require("./service-storage.cjs");

// Personal display data stays separate from model credentials and task inputs.
function createProfileService(profile) {
  const file = path.join(profile, "file-workspace", "personal-profile.json");
  const get = () => read(file, { name: "设计师", bio: "", avatar: "" });
  async function save(input) {
    const name = String(input.name || "").trim();
    const bio = String(input.bio || "").trim();
    const avatar = String(input.avatar || "");
    if (!name || name.length > 60) throw new Error("请输入 60 字以内的姓名");
    if (bio.length > 400) throw new Error("个人简介不能超过 400 字");
    if (
      avatar &&
      (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(avatar) ||
        avatar.length > 1024 * 1024)
    )
      throw new Error("请选择有效的个人头像");
    const value = { name, bio, avatar };
    await atomic(file, value);
    return value;
  }
  return { get, save };
}
module.exports = { createProfileService };
