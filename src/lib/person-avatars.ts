import joeAvatar from "../assets/joe-avatar.webp";
import momAvatar from "../assets/mom-avatar.webp";
import sowmigaAvatar from "../assets/sowmiga-avatar.webp";
import sujithaAvatar from "../assets/sujitha-avatar.webp";
import surekaAvatar from "../assets/sureka-avatar.webp";

const personAvatars: Record<string, string | undefined> = {
  per_joe: joeAvatar,
  per_mom: momAvatar,
  per_sowmiga: sowmigaAvatar,
  per_sujitha: sujithaAvatar,
  per_sureka: surekaAvatar,
};

export function personAvatarSource(ledgerId: string): string | undefined {
  return personAvatars[ledgerId];
}
