// Example GROOT v2.0 Skill / Plugin
// Copy this file to create your own custom instant command!
export const name = "Coin Flip & Dice";
export const description = "Flip a coin or roll a 6-sided die instantly.";
export const trigger = /^(flip a coin|roll a die|roll dice)$/i;

export async function run(input) {
  if (/coin/i.test(input)) {
    return Math.random() < 0.5 ? "🪙 Heads!" : "🪙 Tails!";
  }
  const roll = Math.floor(Math.random() * 6) + 1;
  return `🎲 You rolled a ${roll}!`;
}
