import SciConfLogo from "../../assets/SciConfLogo.png";

/**
 * Componente de identidad visual de SciConf: isotipo a la izquierda
 * y nombre bicolor en tipografía nativa a la derecha.
 */
export default function SciConfBrand({
    iconSize = "h-9 w-9",
    textSize = "text-xl",
}) {
    return (
        <>
            <img
                src={SciConfLogo}
                alt="SciConf Logo"
                className={`${iconSize} shrink-0 object-contain`}
            />
            <span className={`${textSize} font-bold leading-none tracking-tight`}>
                <span className="text-white">Sci</span>
                <span className="text-blue-500">Conf</span>
            </span>
        </>
    );
}
