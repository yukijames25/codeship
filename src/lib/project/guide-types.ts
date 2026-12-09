// 「作り方の道すじ」（content/project-templates/<id>/guide.yaml）の形。読みこみ（loadProjectGuide）は別に作る。

export interface ProjectGuideStep {
  id: string;
  title: string;
  /** このステップで目指すこと */
  goal: string;
  hints: string[];
  /** 使う部品（ファイルや関数の名前など） */
  parts: string[];
  /** 関係する基礎期の課題・解説の id */
  related: string[];
  /** できたかを自分で確かめる方法 */
  done_check: string;
}

export interface ProjectGuide {
  steps: ProjectGuideStep[];
}
