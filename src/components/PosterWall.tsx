import styles from "@/app/sign-in/SignInPage.module.css";

const posters = [0, 14, 4, 11, 7, 16, 3, 18, 5, 12, 1, 20, 8, 6, 19, 2, 15, 9, 13, 21, 10, 17];

export function PosterWall() {
  return (
    <div className={styles.wall} aria-hidden="true">
      {Array.from({ length: 45 }, (_, index) => (
        <img key={index} src={`/cinema/${posters[index % posters.length]}.jpg`} alt="" decoding="async" />
      ))}
    </div>
  );
}
