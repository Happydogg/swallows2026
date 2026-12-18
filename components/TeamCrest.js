// Presentation-only club/team crest emblem for authenticated workspaces.
// Renders the YS emblem for Swallows clubs/teams and a clean monogram shield for other teams.
export const TeamCrest = {
  name: 'TeamCrest',
  props: {
    name: { type: String, default: '' },
    size: { type: String, default: 'md' }
  },
  setup(props) {
    const isSwallows = Vue.computed(() => /swallow/i.test(String(props.name || '')));
    const initials = Vue.computed(() => {
      const parts = String(props.name || '').trim().split(/\s+/).filter(Boolean);
      if (!parts.length) return 'TM';
      return parts.slice(0, 2).map(w => w[0]).join('').toUpperCase();
    });
    const boxClass = Vue.computed(() => ({
      xs: 'h-5 w-5 rounded text-[9px]',
      sm: 'h-7 w-7 rounded-lg text-[10px]',
      md: 'h-11 w-11 rounded-xl text-xs',
      lg: 'h-14 w-14 rounded-2xl text-sm'
    }[props.size] || 'h-11 w-11 rounded-xl text-xs'));
    return { isSwallows, initials, boxClass };
  },
  template: `
    <span aria-hidden="true" :class="boxClass"
      class="inline-grid shrink-0 place-items-center overflow-hidden border border-white/25 bg-[#041d46] font-black tracking-tight text-white shadow-sm">
      <svg v-if="isSwallows" viewBox="0 0 100 100" class="h-full w-full" fill="none">
        <rect width="100" height="100" fill="#041d46"/>
        <path d="M22 21L32 29V49H42V25L52 19V30L60 22L83 29L68 38L58 31L79 71L64 81L50 71L33 81L17 65L33 61L42 68V56H26V35L22 21ZM52 41V66L65 73L70 67L52 41Z" fill="#ffffff" fill-rule="evenodd"/>
      </svg>
      <span v-else>{{ initials }}</span>
    </span>
  `
};
